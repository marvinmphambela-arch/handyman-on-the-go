-- Install in a test Supabase project first. This creates a private manual
-- worklist only. It does not read or delete customer data or Storage objects.
begin;

create schema if not exists hgo_privacy;
revoke all on schema hgo_privacy from public, anon, authenticated, service_role;

create table if not exists hgo_privacy.retention_cases (
  case_reference text not null check (case_reference ~ '^[A-Za-z0-9_-]{1,80}$'),
  record_type text not null check (record_type in (
    'verification_files', 'verification_outcome', 'profile_photo'
  )),
  clock_started_at timestamptz not null,
  appeal_opened_at timestamptz,
  appeal_closed_at timestamptz,
  hold_reason text check (hold_reason in ('investigation', 'dispute', 'legal_obligation')),
  hold_review_at timestamptz,
  completed_at timestamptz,
  completion_reference text check (completion_reference ~ '^[A-Za-z0-9_-]{1,80}$'),
  primary key (case_reference, record_type),
  check (appeal_opened_at is null or record_type = 'verification_files'),
  check (appeal_opened_at is null or appeal_opened_at >= clock_started_at),
  check (appeal_closed_at is null or (
    appeal_opened_at is not null and appeal_closed_at >= appeal_opened_at
  )),
  check ((hold_reason is null) = (hold_review_at is null)),
  check ((completed_at is null) = (completion_reference is null)),
  check (completed_at is null or (
    completed_at >= coalesce(appeal_closed_at, clock_started_at)
    and hold_reason is null
    and (appeal_opened_at is null or appeal_closed_at is not null)
  ))
);

alter table hgo_privacy.retention_cases enable row level security;
revoke all on hgo_privacy.retention_cases from public, anon, authenticated, service_role;

create or replace view hgo_privacy.retention_worklist as
select
  case_reference,
  record_type,
  case
    when appeal_opened_at is not null and appeal_closed_at is null then null
    else coalesce(appeal_closed_at, clock_started_at) + interval '720 hours'
  end as deadline_at,
  hold_review_at,
  case
    when hold_reason is not null then 'on_hold'
    when appeal_opened_at is not null and appeal_closed_at is null then 'appeal_open'
    when now() >= coalesce(appeal_closed_at, clock_started_at) + interval '720 hours' then 'due_or_overdue'
    when now() >= coalesce(appeal_closed_at, clock_started_at) + interval '552 hours' then 'due_within_7_days'
    else 'scheduled'
  end as status
from hgo_privacy.retention_cases
where completed_at is null;

revoke all on hgo_privacy.retention_worklist from public, anon, authenticated, service_role;

commit;
