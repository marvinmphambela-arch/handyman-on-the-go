begin;

create table if not exists public.admin_session_activity (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  last_active_at timestamptz not null
);
alter table public.admin_session_activity enable row level security;
revoke all on public.admin_session_activity from public, anon, authenticated;

create or replace function public.hgo_admin_session_status()
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when not exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
    ) then 'not_admin'
    when not exists (
      select 1 from auth.sessions s
      left join public.admin_session_activity a on a.session_id = s.id
      where s.id::text = auth.jwt()->>'session_id'
        and s.user_id = auth.uid()
        and s.created_at > now() - interval '8 hours'
        and coalesce(a.last_active_at, s.created_at) > now() - interval '30 minutes'
    ) then 'reauthenticate'
    when auth.jwt()->>'aal' is distinct from 'aal2' then 'mfa_required'
    else 'active'
  end;
$$;

create or replace function public.touch_hgo_admin_session()
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  session_status text := public.hgo_admin_session_status();
begin
  if session_status = 'active' then
    insert into public.admin_session_activity (session_id, last_active_at)
    values ((auth.jwt()->>'session_id')::uuid, now())
    on conflict (session_id) do update
    set last_active_at = greatest(admin_session_activity.last_active_at, excluded.last_active_at);
  end if;
  return session_status;
end;
$$;

create or replace function public.is_hgo_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.hgo_admin_session_status() = 'active';
$$;

revoke all on function public.hgo_admin_session_status(), public.touch_hgo_admin_session()
from public, anon, authenticated;
grant execute on function public.hgo_admin_session_status(), public.touch_hgo_admin_session()
to authenticated;

-- Cover older policies that grant access by role directly, as well as
-- the admin's notification feed. Existing permissive policies still apply.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'notifications', 'customer_job_payments', 'handyman_commission_carryforwards',
    'handyman_payout_request_earnings', 'handyman_verification_submissions',
    'platform_financial_settings', 'handyman_access_wallets',
    'handyman_access_wallet_transactions', 'handyman_earnings',
    'handyman_payout_requests'
  ]
  loop
    if to_regclass(format('public.%I', table_name)) is not null then
      execute format('drop policy if exists hgo_admin_session_required on public.%I', table_name);
      execute format(
        'create policy hgo_admin_session_required on public.%I as restrictive
         for all to authenticated
         using ((select public.hgo_admin_session_status()) in (''not_admin'', ''active''))
         with check ((select public.hgo_admin_session_status()) in (''not_admin'', ''active''))',
        table_name
      );
    end if;
  end loop;
end;
$$;

drop policy if exists hgo_admin_session_required on storage.objects;
create policy hgo_admin_session_required on storage.objects as restrictive
  for select to authenticated
  using ((select public.hgo_admin_session_status()) in ('not_admin', 'active'));

commit;
