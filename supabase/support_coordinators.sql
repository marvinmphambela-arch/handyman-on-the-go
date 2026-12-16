-- Apply after support_cases.sql and the booking and payout migrations.
-- Assign access by adding an existing, confirmed staff account UUID to
-- public.support_coordinators in the SQL Editor. Delete that row to revoke it.
begin;

create table if not exists public.support_coordinators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);

create table if not exists public.support_coordinator_audit (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.support_cases(id),
  actor_id uuid not null,
  action text not null check (action in ('reply', 'escalate', 'confirmation_reminder_requested')),
  created_at timestamptz not null default now()
);

alter table public.support_cases add column if not exists escalated_at timestamptz;
alter table public.support_coordinators enable row level security;
alter table public.support_coordinator_audit enable row level security;
revoke all on public.support_coordinators, public.support_coordinator_audit
from public, anon, authenticated;

create or replace function public.is_hgo_support_coordinator()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.support_coordinators s
    join auth.users u on u.id = s.user_id
    join public.profiles p on p.id = s.user_id
    where s.user_id = auth.uid()
      and u.email_confirmed_at is not null
      and p.account_status = 'active'
  );
$$;

drop policy if exists "Coordinators can read support cases" on public.support_cases;
create policy "Coordinators can read support cases" on public.support_cases
for select to authenticated using ((select public.is_hgo_support_coordinator()));

-- The existing support_messages SELECT policy follows access to its case.
-- Coordinator writes are separate so the existing admin safety decisions stay admin-only.
create or replace function public.coordinator_reply_to_case(p_case_id uuid, p_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_hgo_support_coordinator() then
    raise exception 'Support coordinator access is required.' using errcode = '42501';
  end if;

  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Enter a message of up to 3,000 characters.';
  end if;

  update public.support_cases
  set status = 'awaiting_customer', updated_at = now()
  where id = p_case_id and status <> 'resolved';
  if not found then
    raise exception 'This case is unavailable or resolved.';
  end if;

  insert into public.support_messages (case_id, from_support, body)
  values (p_case_id, true, btrim(p_body));

  insert into public.support_coordinator_audit (case_id, actor_id, action)
  values (p_case_id, auth.uid(), 'reply');
end;
$$;

create or replace function public.coordinator_escalate_case(p_case_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_hgo_support_coordinator() then
    raise exception 'Support coordinator access is required.' using errcode = '42501';
  end if;

  update public.support_cases
  set escalated_at = now(), updated_at = now()
  where id = p_case_id and status <> 'resolved' and escalated_at is null;
  if found then
    insert into public.support_coordinator_audit (case_id, actor_id, action)
    values (p_case_id, auth.uid(), 'escalate');
  end if;
end;
$$;

create or replace function public.coordinator_case_details(p_case_id uuid)
returns table (
  full_name text, phone text, email text, role text, account_status text,
  verification_status text, email_verified boolean, services text[], service_areas text[],
  job_title text, job_status text, payment_status text, payout_status text
)
language sql stable security definer set search_path = ''
as $$
  select p.full_name, p.phone, u.email, p.role::text, p.account_status,
         p.verification_status, u.email_confirmed_at is not null,
         p.services, p.service_areas, j.title,
         case when j.safety_review_pending then 'under_review' else j.status::text end,
         payments.statuses, payout.status
  from public.support_cases c
  join public.profiles p on p.id = c.requester_id
  join auth.users u on u.id = p.id
  left join public.jobs j on j.id = c.job_id
    and (j.customer_id = c.requester_id or exists (
      select 1 from public.job_offers o
      where o.job_id = j.id and o.handyman_id = c.requester_id and o.status = 'accepted'
    ))
  left join lateral (
    select string_agg(distinct cp.status, ', ' order by cp.status) as statuses
    from public.customer_job_payments cp where cp.job_id = j.id
  ) payments on true
  left join public.handyman_payout_requests payout
    on payout.id = c.payout_id and payout.handyman_id = c.requester_id
  where c.id = p_case_id and public.is_hgo_support_coordinator();
$$;

create or replace function public.coordinator_request_confirmation_reminder(p_case_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  recipient text;
begin
  if not public.is_hgo_support_coordinator() then
    raise exception 'Support coordinator access is required.' using errcode = '42501';
  end if;

  -- Serialize requests for the same case before checking the audit cooldown.
  perform 1 from public.support_cases
  where id = p_case_id and status <> 'resolved' for update;
  if not found then return null; end if;

  select nullif(btrim(d.email), '') into recipient
  from public.coordinator_case_details(p_case_id) d
  where d.role = 'handyman' and d.account_status = 'active' and not d.email_verified;

  if recipient is null or exists (
    select 1 from public.support_coordinator_audit
    where case_id = p_case_id and action = 'confirmation_reminder_requested'
      and created_at > now() - interval '1 minute'
  ) then return null; end if;

  insert into public.support_coordinator_audit (case_id, actor_id, action)
  values (p_case_id, auth.uid(), 'confirmation_reminder_requested');
  return recipient;
end;
$$;

revoke all on function public.is_hgo_support_coordinator(),
  public.coordinator_reply_to_case(uuid, text), public.coordinator_escalate_case(uuid),
  public.coordinator_case_details(uuid), public.coordinator_request_confirmation_reminder(uuid)
from public, anon, authenticated;

grant execute on function public.is_hgo_support_coordinator(),
  public.coordinator_reply_to_case(uuid, text), public.coordinator_escalate_case(uuid),
  public.coordinator_case_details(uuid), public.coordinator_request_confirmation_reminder(uuid)
to authenticated;

notify pgrst, 'reload schema';
commit;
