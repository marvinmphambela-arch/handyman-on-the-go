-- Apply after booking_chat.sql.
begin;

create table if not exists public.booking_chat_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table public.booking_chat_blocks enable row level security;
revoke all on public.booking_chat_blocks from public, anon, authenticated;

create or replace function public.booking_chat_pair_is_blocked(p_first uuid, p_second uuid)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.booking_chat_blocks
    where (blocker_id, blocked_id) in ((p_first, p_second), (p_second, p_first))
  );
$$;

-- Serialize blocking and new messages even when the same pair has several bookings.
create or replace function public.lock_booking_chat_pair(p_first uuid, p_second uuid)
returns void language sql set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended(
    least(p_first, p_second)::text || '/' || greatest(p_first, p_second)::text, 0
  ));
$$;

create or replace function public.set_booking_chat_block(p_chat_id uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  other_party uuid;
begin
  if p_blocked is null then
    raise exception 'Choose whether to block messaging.' using errcode = '22023';
  end if;

  select case when viewer = j.customer_id then o.handyman_id else j.customer_id end into other_party
  from public.booking_chats c
  join public.job_offers o on o.id = c.offer_id
  join public.jobs j on j.id = o.job_id
  where c.id = p_chat_id and viewer in (j.customer_id, o.handyman_id)
    and o.status = 'accepted' and j.status in ('confirmed', 'in_progress')
  for update of j;
  if not found then
    raise exception 'This booking chat is unavailable.' using errcode = '42501';
  end if;

  perform public.lock_booking_chat_pair(viewer, other_party);
  if p_blocked then
    insert into public.booking_chat_blocks (blocker_id, blocked_id)
    values (viewer, other_party) on conflict do nothing;

    delete from public.notifications where notification_type = 'booking_chat_message'
      and (actor_id, recipient_id) in ((viewer, other_party), (other_party, viewer));
  else
    delete from public.booking_chat_blocks where blocker_id = viewer and blocked_id = other_party;
  end if;
end;
$$;

create or replace function public.guard_blocked_booking_chat_messages()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.lock_booking_chat_pair(new.sender_id, new.recipient_id);
  if public.booking_chat_pair_is_blocked(new.sender_id, new.recipient_id) then
    raise exception 'Messaging is blocked for this booking.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_blocked_booking_chat_messages on public.booking_chat_messages;
create trigger guard_blocked_booking_chat_messages before insert on public.booking_chat_messages
for each row execute function public.guard_blocked_booking_chat_messages();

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
    and not public.booking_chat_pair_is_blocked(j.customer_id, o.handyman_id)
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
  history jsonb := '[]'::jsonb;
  has_older boolean := false;
  chat_blocked boolean;
  blocked_by_viewer boolean;
begin
  select c.id as chat_id, c.confirmed_at, j.id as job_id, j.title as job_title, j.status as job_status, j.safety_review_pending,
    j.handyman_en_route_at, j.handyman_arrived_at,
    case when viewer = j.customer_id then 'customer' else 'handyman' end as viewer_role,
    other.id as other_id, other.full_name as other_name, me.account_status = 'active' as active_account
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

  chat_blocked := public.booking_chat_pair_is_blocked(viewer, booking.other_id);
  select exists (
    select 1 from public.booking_chat_blocks where blocker_id = viewer and blocked_id = booking.other_id
  ) into blocked_by_viewer;

  if not chat_blocked then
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
  end if;

  return jsonb_build_object(
    'chat_id', booking.chat_id, 'offer_id', p_offer_id, 'job_id', booking.job_id, 'job_title', booking.job_title,
    'viewer_role', booking.viewer_role, 'other_name', booking.other_name,
    'status', case when booking.safety_review_pending then 'under_review' else booking.job_status::text end,
    'can_send', booking.active_account and not booking.safety_review_pending and not chat_blocked,
    'chat_blocked', chat_blocked, 'blocked_by_viewer', blocked_by_viewer,
    'confirmed_at', booking.confirmed_at,
    'en_route_at', booking.handyman_en_route_at, 'arrived_at', booking.handyman_arrived_at,
    'messages', history, 'has_older', has_older
  );
end;
$$;

revoke all on function public.booking_chat_pair_is_blocked(uuid, uuid), public.lock_booking_chat_pair(uuid, uuid),
  public.set_booking_chat_block(uuid, boolean), public.guard_blocked_booking_chat_messages() from public, anon, authenticated;
grant execute on function public.set_booking_chat_block(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
