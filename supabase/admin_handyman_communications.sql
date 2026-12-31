-- Apply after support_cases.sql, support_reply_notifications.sql and admin_account_management.sql.
-- Marketing delivery uses the support_alert_resend_api_key Vault secret and the existing HGO sender.
begin;

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.support_staff_message_authors (
  message_id uuid primary key references public.support_messages(id) on delete cascade,
  staff_id uuid not null
);

alter table public.support_staff_message_authors enable row level security;
revoke all on public.support_staff_message_authors from public, anon, authenticated;

create or replace function public.record_support_staff_author()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null then
    insert into public.support_staff_message_authors(message_id, staff_id) values (new.id, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists record_support_staff_author on public.support_messages;
create trigger record_support_staff_author
after insert on public.support_messages
for each row when (new.from_support)
execute function public.record_support_staff_author();

create or replace function public.admin_support_staff_authors(p_case_id uuid)
returns table (message_id uuid, sender_name text)
language sql stable security definer set search_path = ''
as $$
  select a.message_id, coalesce(nullif(btrim(p.full_name), ''), 'HGO staff')
  from public.support_staff_message_authors a
  join public.support_messages m on m.id = a.message_id
  left join public.profiles p on p.id = a.staff_id
  where m.case_id = p_case_id and public.is_hgo_admin();
$$;

create or replace function public.admin_message_handyman(p_handyman_id uuid, p_subject text, p_body text, p_message_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_case_id uuid;
begin
  if not public.is_hgo_admin() then
    raise exception 'Admin access is required.' using errcode = '42501';
  end if;
  if p_message_id is null or coalesce(char_length(btrim(p_subject)), 0) not between 3 and 120
     or coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Enter a subject and message.';
  end if;
  if not exists (select 1 from public.profiles where id = p_handyman_id and role = 'handyman') then
    raise exception 'This handyman account is unavailable.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_message_id::text, 7038));
  select m.case_id into v_case_id
  from public.support_messages m
  join public.support_cases c on c.id = m.case_id
  join public.support_staff_message_authors a on a.message_id = m.id
  where m.id = p_message_id and c.requester_id = p_handyman_id and a.staff_id = auth.uid();
  if found then return v_case_id; end if;

  insert into public.support_cases (requester_id, category, subject, status)
  values (p_handyman_id, 'account', btrim(p_subject), 'awaiting_customer')
  returning id into v_case_id;
  insert into public.support_messages (id, case_id, from_support, body)
  values (p_message_id, v_case_id, true, btrim(p_body));
  return v_case_id;
end;
$$;

create table if not exists public.handyman_marketing_preferences (
  handyman_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  consented_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  consent_id uuid not null default gen_random_uuid(),
  unsubscribe_token uuid not null unique default gen_random_uuid()
);

create table if not exists public.handyman_marketing_consent_history (
  id bigint generated always as identity primary key,
  handyman_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  subscribed boolean not null,
  source text not null check (source in ('profile', 'unsubscribe_link')),
  consent_version text not null default 'hgo-email-marketing-v1',
  recorded_at timestamptz not null default now()
);

create table if not exists public.handyman_marketing_campaigns (
  id uuid primary key,
  created_by uuid not null,
  subject text not null,
  body text not null,
  trade text,
  area text,
  flyer_path text unique,
  link_url text,
  link_label text,
  queued_at timestamptz not null default now()
);

create table if not exists public.handyman_marketing_outbox (
  campaign_id uuid not null references public.handyman_marketing_campaigns(id) on delete cascade,
  handyman_id uuid not null references auth.users(id) on delete cascade,
  consent_id uuid not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'accepted', 'failed', 'skipped')),
  attempts integer not null default 0,
  request_id bigint,
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  primary key (campaign_id, handyman_id)
);

create index if not exists handyman_marketing_outbox_pending_idx
on public.handyman_marketing_outbox (next_attempt_at) where status = 'queued';

alter table public.handyman_marketing_preferences enable row level security;
alter table public.handyman_marketing_consent_history enable row level security;
alter table public.handyman_marketing_campaigns enable row level security;
alter table public.handyman_marketing_outbox enable row level security;
revoke all on public.handyman_marketing_preferences, public.handyman_marketing_consent_history,
  public.handyman_marketing_campaigns, public.handyman_marketing_outbox from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hgo-marketing-flyers', 'hgo-marketing-flyers', false, 5242880, array['image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "HGO admins upload marketing flyers" on storage.objects;
create policy "HGO admins upload marketing flyers" on storage.objects
for insert to authenticated with check (
  bucket_id = 'hgo-marketing-flyers' and public.is_hgo_admin()
  and name ~ ('^' || auth.uid()::text || '/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}[.](png|jpg)$')
);

create or replace function public.get_handyman_marketing_preference()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'subscribed', coalesce(m.withdrawn_at is null and m.email = lower(btrim(u.email)) and u.email_confirmed_at is not null, false),
    'canSubscribe', p.account_status = 'active' and u.email_confirmed_at is not null and nullif(btrim(u.email), '') is not null
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.handyman_marketing_preferences m on m.handyman_id = p.id
  where p.id = auth.uid() and p.role = 'handyman';
$$;

create or replace function public.set_handyman_marketing_preference(p_subscribed boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_email text;
  v_can_subscribe boolean;
begin
  select lower(btrim(u.email)), p.account_status = 'active' and u.email_confirmed_at is not null
  into v_email, v_can_subscribe
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = v_id and p.role = 'handyman';
  if not found or p_subscribed is null then
    raise exception 'Sign in as a handyman to update marketing preferences.' using errcode = '42501';
  end if;

  if p_subscribed then
    if not v_can_subscribe or nullif(v_email, '') is null then
      raise exception 'Confirm your email before subscribing.';
    end if;
    insert into public.handyman_marketing_preferences as existing(handyman_id, email)
    values (v_id, v_email)
    on conflict (handyman_id) do update
      set email = excluded.email, consented_at = now(), withdrawn_at = null, consent_id = gen_random_uuid()
      where existing.withdrawn_at is not null or existing.email is distinct from excluded.email;
  else
    update public.handyman_marketing_preferences set withdrawn_at = now()
    where handyman_id = v_id and withdrawn_at is null returning email into v_email;
  end if;
  if found then
    insert into public.handyman_marketing_consent_history (handyman_id, email, subscribed, source)
    values (v_id, v_email, p_subscribed, 'profile');
  end if;
  return public.get_handyman_marketing_preference();
end;
$$;

create or replace function public.unsubscribe_handyman_marketing(p_token uuid)
returns void
language sql security definer set search_path = ''
as $$
  with withdrawn as (
    update public.handyman_marketing_preferences set withdrawn_at = now()
    where unsubscribe_token = p_token and withdrawn_at is null returning handyman_id, email
  )
  insert into public.handyman_marketing_consent_history (handyman_id, email, subscribed, source)
  select handyman_id, email, false, 'unsubscribe_link' from withdrawn;
$$;

create or replace function public.handyman_marketing_audience(p_trade text, p_area text)
returns table(handyman_id uuid, email text, consent_id uuid)
language sql stable security definer set search_path = ''
as $$
  select p.id, m.email, m.consent_id
  from public.handyman_marketing_preferences m
  join public.profiles p on p.id = m.handyman_id
  join auth.users u on u.id = m.handyman_id
  where m.withdrawn_at is null and p.role = 'handyman' and p.account_status = 'active'
    and u.email_confirmed_at is not null and m.email = lower(btrim(u.email))
    and (p_trade is null or p_trade = any(p.services))
    and (p_area is null or p_area = any(p.service_areas));
$$;

create or replace function public.admin_handyman_marketing_preview(p_trade text, p_area text)
returns integer
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_hgo_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  return (select count(*)::integer from public.handyman_marketing_audience(p_trade, p_area));
end;
$$;

create or replace function public.admin_handyman_marketing_dashboard()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_hgo_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'emailReady', exists (
      select 1 from vault.decrypted_secrets
      where name = 'support_alert_resend_api_key' and nullif(btrim(decrypted_secret), '') is not null
    ),
    'trades', (select coalesce(jsonb_agg(distinct s order by s), '[]'::jsonb)
      from public.profiles p cross join lateral unnest(p.services) s where p.role = 'handyman' and nullif(btrim(s), '') is not null),
    'areas', (select coalesce(jsonb_agg(distinct a order by a), '[]'::jsonb)
      from public.profiles p cross join lateral unnest(p.service_areas) a where p.role = 'handyman' and nullif(btrim(a), '') is not null),
    'campaigns', (select coalesce(jsonb_agg(to_jsonb(summary) order by summary.queued_at desc), '[]'::jsonb)
      from (
        select c.id, c.subject, c.queued_at, c.trade, c.area,
          count(*) filter (where o.status = 'accepted') as accepted,
          count(*) filter (where o.status in ('queued', 'sending')) as pending,
          count(*) filter (where o.status = 'failed') as failed,
          count(*) filter (where o.status = 'skipped') as skipped
        from (select * from public.handyman_marketing_campaigns order by queued_at desc limit 20) c
        left join public.handyman_marketing_outbox o on o.campaign_id = c.id
        group by c.id, c.subject, c.queued_at, c.trade, c.area
      ) summary)
  );
end;
$$;

create or replace function public.admin_queue_handyman_campaign(
  p_campaign_id uuid, p_subject text, p_body text, p_trade text, p_area text,
  p_flyer_path text, p_link_url text, p_link_label text, p_expected_count integer
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_hgo_admin() then raise exception 'Admin access is required.' using errcode = '42501'; end if;
  if p_campaign_id is null or coalesce(p_expected_count, 0) < 1
     or coalesce(char_length(btrim(p_subject)), 0) not between 3 and 120
     or coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000
     or (p_link_url is null) <> (p_link_label is null)
     or (p_link_url is not null and (char_length(p_link_url) > 500 or p_link_url !~ '^https://[a-zA-Z0-9][^[:space:][:cntrl:]]*$'
       or strpos(split_part(p_link_url, '/', 3), '@') > 0 or char_length(btrim(p_link_label)) not between 1 and 60)) then
    raise exception 'Review the subject, message, links and audience before sending.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_campaign_id::text, 7039));
  if exists (select 1 from public.handyman_marketing_campaigns where id = p_campaign_id and created_by = auth.uid()) then
    return p_campaign_id;
  end if;
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'support_alert_resend_api_key' and nullif(btrim(decrypted_secret), '') is not null
  ) then
    raise exception 'Email delivery setup is required before a campaign can be sent.';
  end if;
  if p_flyer_path is not null and (
    p_flyer_path not in (auth.uid()::text || '/' || p_campaign_id::text || '.png',
                        auth.uid()::text || '/' || p_campaign_id::text || '.jpg')
    or not exists (select 1 from storage.objects where bucket_id = 'hgo-marketing-flyers' and name = p_flyer_path)
  ) then
    raise exception 'Upload the campaign flyer again.';
  end if;

  insert into public.handyman_marketing_campaigns(id, created_by, subject, body, trade, area, flyer_path, link_url, link_label)
  values (p_campaign_id, auth.uid(), btrim(p_subject), btrim(p_body), p_trade, p_area, p_flyer_path, p_link_url, btrim(p_link_label));
  insert into public.handyman_marketing_outbox(campaign_id, handyman_id, consent_id)
  select p_campaign_id, a.handyman_id, a.consent_id from public.handyman_marketing_audience(p_trade, p_area) a;
  get diagnostics v_count = row_count;
  if v_count <> p_expected_count then
    raise exception 'The audience changed. Refresh the preview before sending.';
  end if;
  return p_campaign_id;
end;
$$;

create or replace function public.get_published_handyman_flyer(p_campaign_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select flyer_path from public.handyman_marketing_campaigns where id = p_campaign_id;
$$;

create or replace function public.escape_handyman_marketing_html(p_text text)
returns text
language sql immutable strict set search_path = ''
as $$
  select replace(replace(replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), chr(39), '&#39;');
$$;

create or replace function public.deliver_handyman_marketing_campaigns()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_key text;
  item record;
  v_site constant text := 'https://handymanonthego.co.za';
  v_unsubscribe text;
  v_flyer text;
  v_html text;
begin
  if not pg_try_advisory_xact_lock(325707153) then return; end if;

  select nullif(btrim(decrypted_secret), '') into v_key
  from vault.decrypted_secrets where name = 'support_alert_resend_api_key';
  if v_key is null then return; end if;

  update public.handyman_marketing_outbox q set
    status = case when r.status_code between 200 and 299 then 'accepted'
      when q.attempts >= 5 or (r.status_code between 400 and 499 and r.status_code <> 429) then 'failed'
      else 'queued' end,
    next_attempt_at = now() + make_interval(mins => (2 ^ q.attempts)::int),
    request_id = null
  from net._http_response r where q.status = 'sending' and q.request_id = r.id;

  -- A stable provider idempotency key is reused only within its retention window.
  update public.handyman_marketing_outbox set
    status = case when attempts >= 5 or first_attempt_at <= now() - interval '23 hours' then 'failed' else 'queued' end,
    request_id = null
  where status = 'sending' and last_attempt_at <= now() - interval '10 minutes';

  update public.handyman_marketing_outbox set status = 'failed'
  where status = 'queued' and first_attempt_at <= now() - interval '23 hours';

  update public.handyman_marketing_outbox q set status = 'skipped'
  where q.status = 'queued' and not exists (
    select 1 from public.handyman_marketing_preferences m
    join auth.users u on u.id = m.handyman_id join public.profiles p on p.id = m.handyman_id
    where m.handyman_id = q.handyman_id and m.consent_id = q.consent_id and m.withdrawn_at is null
      and u.email_confirmed_at is not null and m.email = lower(btrim(u.email))
      and p.role = 'handyman' and p.account_status = 'active'
  );

  for item in
    select q.campaign_id, q.handyman_id, m.email, m.unsubscribe_token,
           c.subject, c.body, c.flyer_path, c.link_url, c.link_label
    from public.handyman_marketing_outbox q
    join public.handyman_marketing_campaigns c on c.id = q.campaign_id
    join public.handyman_marketing_preferences m on m.handyman_id = q.handyman_id
    join auth.users u on u.id = m.handyman_id join public.profiles p on p.id = m.handyman_id
    where q.status = 'queued' and q.next_attempt_at <= now()
      and m.consent_id = q.consent_id and m.withdrawn_at is null
      and u.email_confirmed_at is not null and m.email = lower(btrim(u.email))
      and p.role = 'handyman' and p.account_status = 'active'
    order by q.next_attempt_at, q.campaign_id, q.handyman_id limit 2
    for update of q skip locked for share of m
  loop
    v_unsubscribe := v_site || '/marketing/unsubscribe?token=' || item.unsubscribe_token::text;
    v_flyer := case when item.flyer_path is not null then v_site || '/api/marketing/flyers/' || item.campaign_id::text end;
    v_html := '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#10283d">'
      || '<div style="padding:18px;background:#10283d;color:#fff;font-weight:bold">Handyman On The Go</div>'
      || '<div style="padding:18px"><h1 style="font-size:24px">' || public.escape_handyman_marketing_html(item.subject) || '</h1><p>'
      || replace(public.escape_handyman_marketing_html(item.body), chr(10), '<br>') || '</p>'
      || coalesce('<p><img style="max-width:100%;height:auto" width="540" src="' || v_flyer || '" alt="HGO flyer"></p>', '')
      || coalesce('<p><a style="display:inline-block;padding:12px 18px;background:#f68d32;color:#10283d" href="'
        || public.escape_handyman_marketing_html(item.link_url) || '">' || public.escape_handyman_marketing_html(item.link_label) || '</a></p>', '')
      || '<p style="margin-top:24px">You opted in to HGO marketing emails. <a href="' || v_unsubscribe || '">Unsubscribe</a></p></div></div>';

    update public.handyman_marketing_outbox
    set request_id = net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key,
        'Idempotency-Key', 'hgo-marketing/' || item.campaign_id::text || '/' || item.handyman_id::text
      ),
      body := jsonb_build_object(
        'from', 'Handyman On The Go <accounts@handymanonthego.co.za>',
        'to', jsonb_build_array(item.email), 'reply_to', 'support@handymanonthego.co.za',
        'subject', item.subject, 'html', v_html,
        'text', item.body || coalesce(chr(10) || v_flyer, '') || coalesce(chr(10) || item.link_label || ' ' || item.link_url, '')
          || chr(10) || chr(10) || 'Unsubscribe from HGO marketing emails ' || v_unsubscribe,
        'headers', jsonb_build_object(
          'List-Unsubscribe', '<' || v_site || '/api/marketing/unsubscribe?token=' || item.unsubscribe_token::text || '>',
          'List-Unsubscribe-Post', 'List-Unsubscribe=One-Click'
        )
      ),
      timeout_milliseconds := 15000
    ),
    status = 'sending', attempts = attempts + 1, first_attempt_at = coalesce(first_attempt_at, now()), last_attempt_at = now()
    where campaign_id = item.campaign_id and handyman_id = item.handyman_id;
  end loop;
end;
$$;

revoke all on function public.record_support_staff_author(), public.admin_support_staff_authors(uuid),
  public.admin_message_handyman(uuid, text, text, uuid), public.get_handyman_marketing_preference(),
  public.set_handyman_marketing_preference(boolean), public.unsubscribe_handyman_marketing(uuid),
  public.handyman_marketing_audience(text, text), public.admin_handyman_marketing_preview(text, text),
  public.admin_handyman_marketing_dashboard(),
  public.admin_queue_handyman_campaign(uuid, text, text, text, text, text, text, text, integer),
  public.get_published_handyman_flyer(uuid), public.escape_handyman_marketing_html(text),
  public.deliver_handyman_marketing_campaigns()
from public, anon, authenticated;

grant execute on function public.admin_support_staff_authors(uuid), public.admin_message_handyman(uuid, text, text, uuid),
  public.get_handyman_marketing_preference(), public.set_handyman_marketing_preference(boolean),
  public.admin_handyman_marketing_preview(text, text), public.admin_handyman_marketing_dashboard(),
  public.admin_queue_handyman_campaign(uuid, text, text, text, text, text, text, text, integer)
to authenticated;
grant execute on function public.unsubscribe_handyman_marketing(uuid), public.get_published_handyman_flyer(uuid)
to anon, authenticated;

do $$
begin
  perform cron.schedule('hgo-handyman-marketing', '10 seconds', 'select public.deliver_handyman_marketing_campaigns()');
end;
$$;
notify pgrst, 'reload schema';

commit;
