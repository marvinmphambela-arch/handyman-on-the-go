-- Apply after support_email_alerts.sql and handyman_verification_submissions.sql.
-- Uses the existing Resend key in Vault and schedules approval emails only.
begin;

create table if not exists public.handyman_approval_email_outbox (
  handyman_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  attempts integer not null default 0,
  request_id bigint,
  delivered_at timestamptz,
  stopped_at timestamptz
);

alter table public.handyman_approval_email_outbox enable row level security;
revoke all on public.handyman_approval_email_outbox from public, anon, authenticated;

create index if not exists handyman_approval_email_outbox_pending_idx
  on public.handyman_approval_email_outbox (next_attempt_at)
  where delivered_at is null and stopped_at is null;

create or replace function public.enqueue_handyman_approval_email()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.handyman_approval_email_outbox (handyman_id)
  values (new.handyman_id)
  on conflict (handyman_id) do nothing;
  return new;
end;
$$;

revoke all on function public.enqueue_handyman_approval_email() from public, anon, authenticated;

drop trigger if exists enqueue_handyman_approval_email on public.handyman_verification_submissions;
create trigger enqueue_handyman_approval_email
after update of status on public.handyman_verification_submissions
for each row when (old.status = 'under_review' and new.status = 'approved')
execute function public.enqueue_handyman_approval_email();

create or replace function public.deliver_handyman_approval_emails()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  api_key text;
  item record;
begin
  if not pg_try_advisory_xact_lock(325707147) then
    return;
  end if;

  update public.handyman_approval_email_outbox q
  set delivered_at = now()
  from net._http_response r
  where q.request_id = r.id and q.delivered_at is null and q.stopped_at is null
    and r.status_code between 200 and 299;

  update public.handyman_approval_email_outbox
  set stopped_at = now()
  where delivered_at is null and stopped_at is null and next_attempt_at <= now()
    and (attempts >= 7 or created_at <= now() - interval '23 hours');

  select decrypted_secret into api_key
  from vault.decrypted_secrets where name = 'support_alert_resend_api_key';
  if nullif(btrim(api_key), '') is null then
    return;
  end if;

  for item in
    select q.handyman_id, q.attempts, u.email
    from public.handyman_approval_email_outbox q
    join auth.users u on u.id = q.handyman_id
    where q.delivered_at is null and q.stopped_at is null and q.next_attempt_at <= now()
      and u.email_confirmed_at is not null and nullif(btrim(u.email), '') is not null
    order by q.next_attempt_at, q.handyman_id
    limit 30
  loop
    update public.handyman_approval_email_outbox
    set request_id = net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || api_key,
        'Idempotency-Key', 'hgo-handyman-approval/' || item.handyman_id::text
      ),
      body := jsonb_build_object(
        'from', 'HGO Accounts <accounts@handymanonthego.co.za>',
        'to', jsonb_build_array(item.email),
        'subject', 'Your HGO handyman verification is approved',
        'text', 'Your handyman identity verification is approved. Sign in to HGO to open your handyman dashboard: https://handymanonthego.co.za/handyman',
        'html', $email$
<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#f7f0e5;font-family:Arial,sans-serif;color:#08263b">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;margin:0 auto;background:#fff">
    <tr><td align="center" bgcolor="#08263b" style="padding:28px 24px;color:#fff">
      <img src="https://handymanonthego.co.za/hgo-home-192.png" width="64" height="64" alt="HGO logo" style="display:block;margin:0 auto 12px;border:0">
      <strong style="font-size:22px">Handyman on the Go</strong>
    </td></tr>
    <tr><td style="padding:28px 24px">
      <h1 style="margin:0 0 16px;font-size:26px">Your handyman verification is approved</h1>
      <p style="margin:0 0 22px;font-size:16px;line-height:1.5">Thanks for completing identity verification. Sign in to HGO to open your handyman dashboard.</p>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0">
        <tr><td bgcolor="#ff901f" style="border-radius:8px">
          <a href="https://handymanonthego.co.za/handyman" style="display:inline-block;padding:14px 22px;color:#08263b;font-weight:bold;text-decoration:none">Open my dashboard</a>
        </td></tr>
      </table>
      <p style="margin:22px 0 0;font-size:14px">Need help? Email <a href="mailto:support@handymanonthego.co.za" style="color:#154d70">HGO Support</a>.</p>
    </td></tr>
  </table>
</body>
</html>
$email$
      ),
      timeout_milliseconds := 15000
    ),
    attempts = item.attempts + 1,
    next_attempt_at = now() + make_interval(mins => (2 ^ item.attempts)::int)
    where handyman_id = item.handyman_id;
  end loop;
end;
$$;

revoke all on function public.deliver_handyman_approval_emails() from public, anon, authenticated;

select cron.schedule(
  'hgo-handyman-approval-emails', '* * * * *',
  'select public.deliver_handyman_approval_emails()'
);

commit;
