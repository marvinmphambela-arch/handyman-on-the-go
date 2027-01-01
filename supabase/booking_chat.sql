-- Apply after the shared booking notifications and safety review migrations.
begin;

create table if not exists public.booking_chats (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null unique references public.job_offers(id) on delete cascade,
  confirmed_at timestamptz default now()
);

create table if not exists public.booking_chat_messages (
  id uuid primary key,
  chat_id uuid not null references public.booking_chats(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);

alter table public.booking_chats enable row level security;
alter table public.booking_chat_messages enable row level security;
revoke all on public.booking_chats, public.booking_chat_messages from public, anon, authenticated;

create index if not exists booking_chat_messages_order_idx
  on public.booking_chat_messages (chat_id, created_at desc, id desc);
create index if not exists booking_chat_messages_unread_idx
  on public.booking_chat_messages (recipient_id, chat_id) where read_at is null;
create index if not exists notifications_booking_chat_idx
  on public.notifications ((metadata ->> 'booking_chat_id')) where notification_type = 'booking_chat_message';

create or replace function public.clear_booking_chat_alerts()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.notifications
  where notification_type = 'booking_chat_message' and metadata ->> 'booking_chat_id' = old.id::text;
  return old;
end;
$$;

drop trigger if exists clear_booking_chat_alerts on public.booking_chats;
create trigger clear_booking_chat_alerts after delete on public.booking_chats
for each row execute function public.clear_booking_chat_alerts();

create or replace function public.sync_chat_with_booking()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.customer_id is distinct from old.customer_id then
    delete from public.booking_chats c using public.job_offers o
    where o.id = c.offer_id and o.job_id = new.id;
  end if;

  if new.status in ('confirmed', 'in_progress') then
    insert into public.booking_chats (offer_id)
    select o.id from public.job_offers o where o.job_id = new.id and o.status = 'accepted'
    on conflict (offer_id) do nothing;
  else
    delete from public.booking_chats c using public.job_offers o
    where o.id = c.offer_id and o.job_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_chat_with_booking on public.jobs;
create trigger sync_chat_with_booking after update of status, customer_id on public.jobs
for each row when ((old.status, old.customer_id) is distinct from (new.status, new.customer_id))
execute function public.sync_chat_with_booking();

create or replace function public.sync_chat_with_offer()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (old.handyman_id, old.job_id) is distinct from (new.handyman_id, new.job_id) then
    delete from public.booking_chats where offer_id = new.id;
  end if;

  if new.status = 'accepted' then
    insert into public.booking_chats (offer_id)
    select new.id from public.jobs j where j.id = new.job_id and j.status in ('confirmed', 'in_progress')
    on conflict (offer_id) do nothing;
  else
    delete from public.booking_chats where offer_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_chat_with_offer on public.job_offers;
create trigger sync_chat_with_offer after insert or update of status, handyman_id, job_id on public.job_offers
for each row execute function public.sync_chat_with_offer();

insert into public.booking_chats (offer_id, confirmed_at)
select o.id, n.created_at
from public.job_offers o
join public.jobs j on j.id = o.job_id
left join public.notifications n on n.event_key = 'offer_accepted:' || o.id::text
where o.status = 'accepted' and j.status in ('confirmed', 'in_progress')
on conflict (offer_id) do nothing;

create or replace function public.list_booking_chats()
returns table (offer_id uuid, job_id uuid, unread integer)
language sql stable security definer set search_path = ''
as $$
  with unread_counts as (
    select m.chat_id, count(*)::integer as unread
    from public.booking_chat_messages m
    where m.recipient_id = auth.uid() and m.read_at is null
    group by m.chat_id
  )
  select o.id, j.id, coalesce(u.unread, 0)
  from public.booking_chats c
  join public.job_offers o on o.id = c.offer_id
  join public.jobs j on j.id = o.job_id
  left join unread_counts u on u.chat_id = c.id
  where auth.uid() in (j.customer_id, o.handyman_id)
    and o.status = 'accepted' and j.status in ('confirmed', 'in_progress');
$$;

create or replace function public.get_booking_chat(p_offer_id uuid, p_before_message_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  booking record;
  before_time timestamptz;
  history jsonb;
  has_older boolean;
begin
  select c.id as chat_id, c.confirmed_at, j.id as job_id, j.title as job_title, j.status as job_status, j.safety_review_pending,
    j.handyman_en_route_at, j.handyman_arrived_at,
    case when viewer = j.customer_id then 'customer' else 'handyman' end as viewer_role,
    other.full_name as other_name, me.account_status = 'active' as active_account
  into booking
  from public.booking_chats c
  join public.job_offers o on o.id = c.offer_id
  join public.jobs j on j.id = o.job_id
  join public.profiles me on me.id = viewer
  join public.profiles other on other.id = case
    when viewer = j.customer_id then o.handyman_id else j.customer_id end
  where o.id = p_offer_id and viewer in (j.customer_id, o.handyman_id)
    and o.status = 'accepted' and j.status in ('confirmed', 'in_progress');
  if not found then
    raise exception 'This booking chat is unavailable.' using errcode = '42501';
  end if;

  if p_before_message_id is not null then
    select m.created_at into before_time from public.booking_chat_messages m
    where m.id = p_before_message_id and m.chat_id = booking.chat_id;
    if not found then
      raise exception 'This message page is unavailable.' using errcode = '22023';
    end if;
  end if;

  with recent as (
    select m.id, m.body, m.created_at, m.sender_id = viewer as mine,
      m.recipient_id = viewer and m.read_at is null as unread
    from public.booking_chat_messages m
    where m.chat_id = booking.chat_id
      and (p_before_message_id is null or (m.created_at, m.id) < (before_time, p_before_message_id))
    order by m.created_at desc, m.id desc
    limit 51
  ), shown as (
    select * from recent order by created_at desc, id desc limit 50
  )
  select coalesce(jsonb_agg(s order by s.created_at, s.id), '[]'::jsonb),
    (select count(*) > 50 from recent)
  into history, has_older from shown s;

  return jsonb_build_object(
    'chat_id', booking.chat_id, 'offer_id', p_offer_id, 'job_id', booking.job_id, 'job_title', booking.job_title,
    'viewer_role', booking.viewer_role, 'other_name', booking.other_name,
    'status', case when booking.safety_review_pending then 'under_review' else booking.job_status::text end,
    'can_send', booking.active_account and not booking.safety_review_pending,
    'confirmed_at', booking.confirmed_at,
    'en_route_at', booking.handyman_en_route_at, 'arrived_at', booking.handyman_arrived_at,
    'messages', history, 'has_older', has_older
  );
end;
$$;

create or replace function public.send_booking_chat_message(p_chat_id uuid, p_message_id uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  message_text text := btrim(p_body);
  booking record;
  offer record;
  recipient uuid;
begin
  if p_message_id is null or message_text is null or char_length(message_text) > 2000
     or message_text !~ '[^[:space:]]' then
    raise exception 'Enter a message of up to 2,000 characters.' using errcode = '22023';
  end if;

  select j.id, j.customer_id, j.status, j.safety_review_pending into booking
  from public.booking_chats c
  join public.job_offers o on o.id = c.offer_id
  join public.jobs j on j.id = o.job_id
  where c.id = p_chat_id and viewer in (j.customer_id, o.handyman_id)
  for update of j;
  if not found then
    raise exception 'This booking chat is unavailable.' using errcode = '42501';
  end if;

  select o.id, o.handyman_id into offer
  from public.booking_chats c join public.job_offers o on o.id = c.offer_id
  where c.id = p_chat_id and o.status = 'accepted';
  if not found or booking.status not in ('confirmed', 'in_progress') then
    raise exception 'This booking chat has ended.' using errcode = '42501';
  end if;

  if exists (select 1 from public.booking_chat_messages m
    where m.id = p_message_id and m.chat_id = p_chat_id
      and m.sender_id = viewer and m.body = message_text) then
    return p_message_id;
  end if;

  if booking.safety_review_pending or not exists (
    select 1 from public.profiles p where p.id = viewer and p.account_status = 'active'
  ) then
    raise exception 'Messaging is paused for this booking.' using errcode = '22023';
  end if;

  recipient := case when viewer = booking.customer_id then offer.handyman_id else booking.customer_id end;
  insert into public.booking_chat_messages (id, chat_id, sender_id, recipient_id, body)
  values (p_message_id, p_chat_id, viewer, recipient, message_text);

  insert into public.notifications (
    recipient_id, recipient_role, actor_id, job_id, notification_type, title, message, event_key, metadata
  ) values (
    recipient, case when viewer = booking.customer_id then 'handyman' else 'customer' end,
    viewer, booking.id, 'booking_chat_message', 'New booking message',
    'Open your booking chat to read the message.',
    'booking_chat_message:' || p_message_id::text,
    jsonb_build_object('booking_chat_offer_id', offer.id, 'booking_chat_id', p_chat_id)
  );

  return p_message_id;
end;
$$;

create or replace function public.mark_booking_chat_read(p_chat_id uuid, p_message_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(cardinality(p_message_ids), 0) not between 1 and 50 then return; end if;

  with read_messages as (
    update public.booking_chat_messages m set read_at = now()
    where m.chat_id = p_chat_id and m.recipient_id = auth.uid()
      and m.id = any(p_message_ids) and m.read_at is null
    returning m.id
  )
  update public.notifications n set read_at = now()
  where n.recipient_id = auth.uid() and n.read_at is null
    and n.event_key in (select 'booking_chat_message:' || id::text from read_messages);
end;
$$;

revoke all on function public.clear_booking_chat_alerts(), public.sync_chat_with_booking(), public.sync_chat_with_offer(),
  public.list_booking_chats(), public.get_booking_chat(uuid, uuid),
  public.send_booking_chat_message(uuid, uuid, text), public.mark_booking_chat_read(uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.list_booking_chats(), public.get_booking_chat(uuid, uuid),
  public.send_booking_chat_message(uuid, uuid, text), public.mark_booking_chat_read(uuid, uuid[])
  to authenticated;

notify pgrst, 'reload schema';
commit;
