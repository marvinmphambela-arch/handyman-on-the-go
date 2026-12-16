-- Configure Vault secrets hgo_auth_project_url and hgo_auth_public_key
-- with this project's HTTPS Supabase URL and its publishable or anon key.
-- Apply after pg_cron and pg_net are active. Auth uses the existing signup template.
begin;

create table if not exists public.handyman_confirmation_reminder_settings (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz not null default now()
);

insert into public.handyman_confirmation_reminder_settings default values
on conflict do nothing;

create table if not exists public.handyman_confirmation_reminders (
  handyman_id uuid not null references auth.users(id) on delete cascade,
  stage text not null check (stage in ('catch_up', '24_hours', '72_hours')),
  attempts integer not null default 0,
  request_id bigint,
  next_attempt_at timestamptz not null default now(),
  accepted_at timestamptz,
  stopped_at timestamptz,
  primary key (handyman_id, stage)
);

alter table public.handyman_confirmation_reminder_settings enable row level security;
alter table public.handyman_confirmation_reminders enable row level security;
revoke all on public.handyman_confirmation_reminder_settings, public.handyman_confirmation_reminders
from public, anon, authenticated;

create or replace function public.deliver_handyman_confirmation_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  public_key text;
  reminder record;
begin
  if not pg_try_advisory_xact_lock(325707148) then
    return;
  end if;

  select rtrim(btrim(decrypted_secret), '/') into project_url
  from vault.decrypted_secrets where name = 'hgo_auth_project_url';
  select nullif(btrim(decrypted_secret), '') into public_key
  from vault.decrypted_secrets where name = 'hgo_auth_public_key';
  if project_url is null or project_url !~ '^https://[a-z0-9]+[.]supabase[.]co$' or public_key is null then
    return;
  end if;

  update public.handyman_confirmation_reminders q
  set accepted_at = case when r.status_code between 200 and 299 then now() end,
      stopped_at = case
        when r.status_code between 200 and 299 then null
        when q.attempts >= 3 or (r.status_code between 400 and 499 and r.status_code <> 429) then now()
      end,
      request_id = null
  from net._http_response r
  where q.request_id = r.id and q.accepted_at is null and q.stopped_at is null;

  -- A missing response leaves delivery uncertain. Avoid resending that request.
  update public.handyman_confirmation_reminders
  set stopped_at = now()
  where request_id is not null and accepted_at is null and stopped_at is null
    and next_attempt_at < now() - interval '30 minutes';

  select u.id, u.email, candidate.stage
  into reminder
  from public.profiles p
  join auth.users u on u.id = p.id
  cross join public.handyman_confirmation_reminder_settings settings
  cross join lateral (
    select case
      when u.created_at < settings.activated_at then 'catch_up'
      when u.created_at <= now() - interval '72 hours' then '72_hours'
      when u.created_at <= now() - interval '24 hours' then '24_hours'
    end as stage
  ) candidate
  left join public.handyman_confirmation_reminders q
    on q.handyman_id = u.id and q.stage = candidate.stage
  left join public.handyman_confirmation_reminders first_reminder
    on first_reminder.handyman_id = u.id and first_reminder.stage = '24_hours'
  where p.role = 'handyman'
    and p.account_status = 'active'
    -- Supabase Auth updates this timestamp for both signup and manual resends.
    and (u.confirmation_sent_at is null or u.confirmation_sent_at <= now() - interval '3 hours')
    and u.email_confirmed_at is null
    and nullif(btrim(u.email), '') is not null
    and candidate.stage is not null
    and q.accepted_at is null and q.stopped_at is null and q.request_id is null
    and (q.next_attempt_at is null or q.next_attempt_at <= now())
    and (candidate.stage <> '72_hours' or first_reminder.handyman_id is null
      or (first_reminder.request_id is null and first_reminder.next_attempt_at <= now()
        and (first_reminder.accepted_at is null or first_reminder.accepted_at <= now() - interval '48 hours')))
  order by (candidate.stage = 'catch_up'), u.created_at, u.id
  limit 1;

  if not found then
    return;
  end if;

  insert into public.handyman_confirmation_reminders as q
    (handyman_id, stage, attempts, request_id, next_attempt_at)
  values (
    reminder.id,
    reminder.stage,
    1,
    net.http_post(
      url := project_url || '/auth/v1/resend?redirect_to=https%3A%2F%2Fhandymanonthego.co.za%2Fauth%2Fcallback',
      headers := jsonb_build_object('apikey', public_key, 'Content-Type', 'application/json'),
      body := jsonb_build_object('type', 'signup', 'email', reminder.email),
      timeout_milliseconds := 15000
    ),
    now() + interval '15 minutes'
  )
  on conflict (handyman_id, stage) do update
  set attempts = q.attempts + 1,
      request_id = excluded.request_id,
      next_attempt_at = excluded.next_attempt_at;
end;
$$;

revoke all on function public.deliver_handyman_confirmation_reminders()
from public, anon, authenticated;

select cron.schedule(
  'hgo-handyman-confirmation-reminders',
  '*/3 * * * *',
  'select public.deliver_handyman_confirmation_reminders()'
);

commit;
