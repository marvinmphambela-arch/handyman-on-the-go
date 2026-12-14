-- Apply after support_cases.sql. A Resend API key must be stored in Vault
-- as support_alert_resend_api_key with handymanonthego.co.za verified as a sender.
begin;

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.support_email_outbox (
  message_id uuid primary key references public.support_messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  attempts integer not null default 0,
  request_id bigint,
  delivered_at timestamptz,
  stopped_at timestamptz
);

alter table public.support_email_outbox enable row level security;
revoke all on public.support_email_outbox from public, anon, authenticated;

create index if not exists support_email_outbox_pending_idx
  on public.support_email_outbox (next_attempt_at)
  where delivered_at is null and stopped_at is null;

create or replace function public.enqueue_support_email_alert()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.support_email_outbox (message_id)
  values (new.id)
  on conflict (message_id) do nothing;
  return new;
end;
$$;

revoke all on function public.enqueue_support_email_alert() from public, anon, authenticated;

drop trigger if exists enqueue_support_email_alert on public.support_messages;
create trigger enqueue_support_email_alert
after insert on public.support_messages
for each row when (not new.from_support)
execute function public.enqueue_support_email_alert();

create or replace function public.deliver_support_email_alerts()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  api_key text;
  item record;
  case_url text;
begin
  if not pg_try_advisory_xact_lock(325707146) then
    return;
  end if;

  update public.support_email_outbox q
  set delivered_at = now()
  from net._http_response r
  where q.request_id = r.id and q.delivered_at is null and q.stopped_at is null
    and r.status_code between 200 and 299;

  update public.support_email_outbox
  set stopped_at = now()
  where delivered_at is null and stopped_at is null and next_attempt_at <= now()
    and (attempts >= 7 or created_at <= now() - interval '23 hours');

  select decrypted_secret into api_key
  from vault.decrypted_secrets where name = 'support_alert_resend_api_key';
  if nullif(btrim(api_key), '') is null then
    return;
  end if;

  for item in
    select q.message_id, q.attempts, m.case_id
    from public.support_email_outbox q
    join public.support_messages m on m.id = q.message_id
    where q.delivered_at is null and q.stopped_at is null and q.next_attempt_at <= now()
    order by q.next_attempt_at, q.message_id
    limit 30
  loop
    case_url := 'https://handymanonthego.co.za/support?case=' || item.case_id::text;
    update public.support_email_outbox
    set request_id = net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || api_key,
        'Idempotency-Key', 'hgo-support-message/' || item.message_id::text
      ),
      body := jsonb_build_object(
        'from', 'HGO Support Alerts <accounts@handymanonthego.co.za>',
        'to', jsonb_build_array('support@handymanonthego.co.za'),
        'subject', 'New message in the HGO support queue',
        'text', 'Sign in to HGO to read and respond to the support case:' || chr(10) || case_url
      ),
      timeout_milliseconds := 15000
    ),
    attempts = item.attempts + 1,
    next_attempt_at = now() + make_interval(mins => (2 ^ item.attempts)::int)
    where message_id = item.message_id;
  end loop;
end;
$$;

revoke all on function public.deliver_support_email_alerts() from public, anon, authenticated;

select cron.schedule(
  'hgo-support-email-alerts', '* * * * *',
  'select public.deliver_support_email_alerts()'
);

commit;
