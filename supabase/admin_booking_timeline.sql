begin;

create table if not exists public.booking_timeline_events (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs(id) on delete cascade,
  milestone text not null check (milestone in ('accepted', 'started', 'completed', 'cancelled', 'reopened')),
  occurred_at timestamptz not null default now()
);

create index if not exists booking_timeline_events_job_date_idx
  on public.booking_timeline_events (job_id, occurred_at, id);

alter table public.booking_timeline_events enable row level security;
revoke all on public.booking_timeline_events from public, anon, authenticated;

create or replace function public.record_booking_timeline_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  event_name text;
begin
  event_name := case
    when new.status::text = 'confirmed' and old.status::text in ('open', 'offer_selected') then 'accepted'
    when new.status::text = 'in_progress' and old.status::text = 'confirmed' then 'started'
    when new.status::text = 'completed' then 'completed'
    when new.status::text = 'cancelled' then 'cancelled'
    when new.status::text = 'open' and old.status::text = 'cancelled' then 'reopened'
  end;

  if event_name is not null then
    insert into public.booking_timeline_events (job_id, milestone)
    values (new.id, event_name);
  end if;

  return new;
end;
$$;

drop trigger if exists record_booking_timeline_event on public.jobs;
create trigger record_booking_timeline_event
after update of status on public.jobs
for each row when (old.status is distinct from new.status)
execute function public.record_booking_timeline_event();

create or replace function public.admin_get_booking_timeline(p_job_id uuid)
returns table (milestone text, occurred_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_hgo_admin() then
    raise exception 'Only an administrator can view booking timelines.' using errcode = '42501';
  end if;

  return query
  with notification_events as (
    select case n.notification_type
      when 'offer_accepted' then 'accepted'
      when 'work_started' then 'started'
      when 'job_completed' then 'completed'
      when 'booking_cancelled' then 'cancelled'
    end as event_name, n.created_at as event_time
    from public.notifications n
    where n.job_id = p_job_id
      and n.notification_type in ('offer_accepted', 'work_started', 'job_completed', 'booking_cancelled')
  ), recorded as (
    select e.milestone as event_name, e.occurred_at as event_time, e.id
    from public.booking_timeline_events e
    where e.job_id = p_job_id
  ), historical as (
    select n.event_name, min(n.event_time) as event_time
    from notification_events n
    group by n.event_name
    union all
    select 'completed', e.completed_at
    from public.handyman_earnings e
    where e.job_id = p_job_id and not exists (
      select 1 from notification_events n where n.event_name = 'completed'
    )
  ), timeline as (
    select 'posted'::text as event_name, j.created_at as event_time, 0::bigint as id
    from public.jobs j where j.id = p_job_id
    union all
    select r.event_name, r.event_time, r.id from recorded r
    union all
    select h.event_name, h.event_time, 0::bigint
    from historical h
    where not exists (
      select 1 from recorded r where r.event_name = h.event_name and r.event_time <= h.event_time
    )
  )
  select t.event_name, t.event_time
  from timeline t
  order by t.event_time, t.id;
end;
$$;

revoke all on function public.record_booking_timeline_event(),
  public.admin_get_booking_timeline(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_booking_timeline(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
