begin;

create table if not exists public.website_visits (
  id uuid primary key,
  visited_at timestamptz not null default now(),
  landing_page text not null check (landing_page in ('/', '/login', '/signup', '/request', '/help', '/policies')),
  source text not null check (char_length(source) between 1 and 80),
  medium text not null default '' check (char_length(medium) <= 80),
  campaign text not null default '' check (char_length(campaign) <= 80),
  content text not null default '' check (char_length(content) <= 80)
);

create table if not exists public.website_job_attributions (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  visit_id uuid not null references public.website_visits (id) on delete cascade
);

create index if not exists website_visits_visited_at_idx on public.website_visits (visited_at);
create index if not exists website_job_attributions_visit_id_idx on public.website_job_attributions (visit_id);

alter table public.website_visits enable row level security;
alter table public.website_job_attributions enable row level security;
revoke all on public.website_visits, public.website_job_attributions from public, anon, authenticated;
grant select, insert on public.website_visits to service_role;

create or replace function public.attribute_website_job(p_job_id uuid, p_visit_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.website_job_attributions (job_id, visit_id)
  select j.id, coalesce(acquisition.id, visit.id)
  from public.jobs j
  join public.website_visits visit
    on visit.id = p_visit_id
    and j.created_at between visit.visited_at and visit.visited_at + interval '1 day'
  join auth.users u on u.id = j.customer_id
  left join public.website_visits acquisition
    on acquisition.id = case
      when u.raw_user_meta_data ->> 'hgo_website_visit_id' ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
      then (u.raw_user_meta_data ->> 'hgo_website_visit_id')::uuid
    end
    and visit.source = 'direct' and visit.campaign = ''
    and (acquisition.source <> 'direct' or acquisition.campaign <> '')
    and u.created_at between acquisition.visited_at and acquisition.visited_at + interval '1 day'
    and j.created_at <= acquisition.visited_at + interval '30 days'
  where j.id = p_job_id and j.customer_id = auth.uid()
    and j.created_at >= now() - interval '1 day'
  on conflict (job_id) do nothing;
$$;

create or replace function public.admin_website_analytics(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  day_count integer := case when p_days in (7, 30, 90) then p_days else 30 end;
  first_day date := (now() at time zone 'Africa/Johannesburg')::date - (day_count - 1);
  report jsonb;
begin
  if public.is_hgo_admin() is distinct from true then
    raise exception 'Admin access is required.' using errcode = '42501';
  end if;

  with cohort as (
    select v.* from public.website_visits v
    where v.visited_at >= (first_day::timestamp at time zone 'Africa/Johannesburg')
  ), registrations as (
    select v.id as visit_id,
      count(*) filter (where p.role = 'customer') as customer_signups,
      count(*) filter (where p.role = 'handyman') as handyman_signups
    from cohort v
    join auth.users u
      on u.raw_user_meta_data ->> 'hgo_website_visit_id' = v.id::text
      and u.created_at between v.visited_at and v.visited_at + interval '1 day'
    join public.profiles p on p.id = u.id
    group by v.id
  ), job_activity as (
    select a.visit_id, count(*) as jobs_posted,
      count(*) filter (where exists (
        select 1 from public.booking_timeline_events e
        where e.job_id = a.job_id and e.milestone = 'accepted'
      )) as bookings
    from public.website_job_attributions a
    join cohort v on v.id = a.visit_id
    group by a.visit_id
  ), activity as (
    select v.source, v.medium, v.campaign, v.content, v.landing_page,
      (v.visited_at at time zone 'Africa/Johannesburg')::date as visit_day,
      coalesce(r.customer_signups, 0) as customer_signups,
      coalesce(r.handyman_signups, 0) as handyman_signups,
      coalesce(j.jobs_posted, 0) as jobs_posted,
      coalesce(j.bookings, 0) as bookings
    from cohort v
    left join registrations r on r.visit_id = v.id
    left join job_activity j on j.visit_id = v.id
  ), days as (
    select first_day + d.day_offset as day,
      count(a.visit_day) as visits
    from generate_series(0, day_count - 1) d(day_offset)
    left join activity a on a.visit_day = first_day + d.day_offset
    group by first_day + d.day_offset
  ), campaigns as (
    select source, medium, campaign, content, landing_page, count(*) as visits,
      sum(customer_signups) as customer_signups, sum(handyman_signups) as handyman_signups,
      sum(jobs_posted) as jobs_posted, sum(bookings) as bookings
    from activity
    group by source, medium, campaign, content, landing_page
  ), top_campaigns as (
    select * from campaigns
    order by visits desc, source, medium, campaign, content, landing_page
    limit 100
  )
  select jsonb_build_object(
    'visits', count(*),
    'customer_signups', coalesce(sum(a.customer_signups), 0),
    'handyman_signups', coalesce(sum(a.handyman_signups), 0),
    'jobs_posted', coalesce(sum(a.jobs_posted), 0),
    'bookings', coalesce(sum(a.bookings), 0),
    'by_day', (select jsonb_agg(d order by d.day) from days d),
    'campaign_count', (select count(*) from campaigns),
    'campaigns', coalesce((select jsonb_agg(c order by c.visits desc, c.source, c.medium, c.campaign, c.content, c.landing_page)
      from top_campaigns c), '[]'::jsonb)
  ) into report
  from activity a;

  return report;
end;
$$;

revoke all on function public.attribute_website_job(uuid, uuid),
  public.admin_website_analytics(integer) from public, anon, authenticated;
grant execute on function public.attribute_website_job(uuid, uuid),
  public.admin_website_analytics(integer) to authenticated;

notify pgrst, 'reload schema';
commit;
