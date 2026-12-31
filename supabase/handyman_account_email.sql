-- Apply after admin_handyman_communications.sql. Reuses HGO's configured
-- Resend sender, Vault secret, pg_net and pg_cron.
begin;

create table if not exists public.handyman_account_email_outbox (
  message_id uuid primary key references public.support_messages(id) on delete cascade,
  recipient_email text not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'accepted', 'failed', 'skipped')),
  attempts integer not null default 0,
  request_id bigint,
  queued_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now()
);

alter table public.handyman_account_email_outbox enable row level security;
revoke all on public.handyman_account_email_outbox from public, anon, authenticated;

create index if not exists handyman_account_email_outbox_pending_idx
  on public.handyman_account_email_outbox (next_attempt_at) where status = 'queued';

create or replace function public.handyman_confirmed_account_email(p_handyman_id uuid)
returns text language sql stable set search_path = ''
as $$
  select nullif(btrim(u.email), '')
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_handyman_id and p.role = 'handyman' and u.email_confirmed_at is not null;
$$;

create or replace function public.admin_handyman_account_email_status(p_handyman_id uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_hgo_admin() then
    raise exception 'Admin access is required.' using errcode = '42501';
  end if;
  if public.handyman_confirmed_account_email(p_handyman_id) is null then
    return 'unconfirmed';
  end if;
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'support_alert_resend_api_key' and nullif(btrim(decrypted_secret), '') is not null
  ) then
    return 'unavailable';
  end if;
  return 'ready';
end;
$$;

create or replace function public.admin_email_handyman(p_handyman_id uuid, p_subject text, p_body text, p_message_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_case_id uuid;
  v_email text;
begin
  -- The existing RPC checks Admin access and serializes retries for this message.
  v_case_id := public.admin_message_handyman(p_handyman_id, p_subject, p_body, p_message_id);
  if not exists (
    select 1 from public.support_messages m join public.support_cases c on c.id = m.case_id
    where m.id = p_message_id and c.id = v_case_id and c.subject = btrim(p_subject) and m.body = btrim(p_body)
  ) then
    raise exception 'This message was already saved with different text. Open the conversation to review it.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.handyman_account_email_outbox where message_id = p_message_id) then
    return v_case_id;
  end if;

  v_email := public.handyman_confirmed_account_email(p_handyman_id);
  if v_email is null then
    raise exception 'The handyman needs a confirmed email address before you can send an email copy.'
      using errcode = '22023';
  end if;
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'support_alert_resend_api_key' and nullif(btrim(decrypted_secret), '') is not null
  ) then
    raise exception 'Account email needs setup.' using errcode = '22023';
  end if;

  insert into public.handyman_account_email_outbox(message_id, recipient_email) values (p_message_id, v_email);
  return v_case_id;
end;
$$;

create or replace function public.deliver_handyman_account_emails()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_key text;
  item record;
begin
  if not pg_try_advisory_xact_lock(325707159) then return; end if;

  update public.handyman_account_email_outbox q
  set status = case when r.status_code between 200 and 299 then 'accepted'
      when q.attempts >= 5 or (r.status_code between 400 and 499 and r.status_code not in (408, 429)) then 'failed'
      else 'queued' end,
    request_id = null,
    next_attempt_at = now() + make_interval(mins => (2 ^ q.attempts)::int)
  from net._http_response r where q.status = 'sending' and q.request_id = r.id;

  -- Keep retries within the provider's idempotency retention window.
  update public.handyman_account_email_outbox
  set status = case when attempts >= 5 then 'failed' else 'queued' end, request_id = null
  where status = 'sending' and last_attempt_at <= now() - interval '10 minutes';
  update public.handyman_account_email_outbox set status = 'failed'
  where status = 'queued' and queued_at <= now() - interval '23 hours';

  update public.handyman_account_email_outbox q set status = 'skipped'
  from public.support_messages m join public.support_cases c on c.id = m.case_id
  where q.message_id = m.id and q.status = 'queued'
    and q.recipient_email is distinct from public.handyman_confirmed_account_email(c.requester_id);

  select nullif(btrim(decrypted_secret), '') into v_key
  from vault.decrypted_secrets where name = 'support_alert_resend_api_key';
  if v_key is null then return; end if;

  for item in
    select q.message_id, q.recipient_email, m.body, c.subject, c.id as case_id
    from public.handyman_account_email_outbox q
    join public.support_messages m on m.id = q.message_id
    join public.support_cases c on c.id = m.case_id
    where q.status = 'queued' and q.next_attempt_at <= now()
      and q.recipient_email = public.handyman_confirmed_account_email(c.requester_id)
    order by q.next_attempt_at, q.message_id
    limit 2 for update of q skip locked
  loop
    update public.handyman_account_email_outbox
    set status = 'sending', attempts = attempts + 1, last_attempt_at = now(),
      request_id = net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || v_key,
          'Idempotency-Key', 'hgo-handyman-account/' || item.message_id::text
        ),
        body := jsonb_build_object(
          'from', 'Handyman On The Go Accounts <accounts@handymanonthego.co.za>',
          'to', jsonb_build_array(item.recipient_email),
          'reply_to', 'support@handymanonthego.co.za',
          'subject', item.subject,
          'text', item.body || chr(10) || chr(10)
            || 'View or reply in HGO Support: https://handymanonthego.co.za/support?case=' || item.case_id::text
        ),
        timeout_milliseconds := 15000
      )
    where message_id = item.message_id;
  end loop;
end;
$$;

revoke all on function public.handyman_confirmed_account_email(uuid),
  public.admin_handyman_account_email_status(uuid), public.admin_email_handyman(uuid, text, text, uuid),
  public.deliver_handyman_account_emails() from public, anon, authenticated;
grant execute on function public.admin_handyman_account_email_status(uuid),
  public.admin_email_handyman(uuid, text, text, uuid) to authenticated;

do $$
begin
  perform cron.schedule('hgo-handyman-account-email', '* * * * *', 'select public.deliver_handyman_account_emails()');
end;
$$;

notify pgrst, 'reload schema';
commit;
