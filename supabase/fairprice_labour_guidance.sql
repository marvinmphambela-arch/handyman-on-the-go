begin;

-- Approved per-job guidance is separate from hourly catalogue rates.
create table if not exists public.fairprice_labour_ranges (
  service_category_id uuid not null references public.service_categories(id),
  city_key text not null,
  urgency text not null check (urgency in ('standard', 'urgent', 'emergency')),
  low_zar integer not null check (low_zar > 0),
  high_zar integer not null check (high_zar >= low_zar),
  job_count integer not null check (job_count >= 10),
  approved_at timestamptz not null default now(),
  approved_by uuid not null references public.profiles(id),
  primary key (service_category_id, city_key, urgency)
);

alter table public.fairprice_labour_ranges enable row level security;
revoke all on public.fairprice_labour_ranges from public, anon, authenticated;

create or replace view public.fairprice_labour_proposals as
select j.service_category_id, lower(btrim(j.city)) as city_key, j.urgency,
       round(percentile_cont(0.25) within group (order by e.labour_amount_zar)::numeric)::integer as low_zar,
       round(percentile_cont(0.75) within group (order by e.labour_amount_zar)::numeric)::integer as high_zar,
       count(*)::integer as job_count
from public.handyman_earnings e
join public.jobs j on j.id = e.job_id
join public.service_categories s on s.id = j.service_category_id and s.active
where j.status = 'completed'
  and btrim(j.city) <> ''
  and e.payment_method = 'platform'
  and e.status in ('held', 'available', 'paid')
  and e.labour_amount_zar > 0
  and e.completed_at between now() - interval '180 days' and now()
  and exists (
    select 1 from public.customer_job_payments p
    where p.job_id = j.id and p.customer_id = j.customer_id
      and p.handyman_id = e.handyman_id
      and p.status = 'paid' and p.currency = 'ZAR' and p.amount_zar = e.labour_amount_zar
  )
group by j.service_category_id, lower(btrim(j.city)), j.urgency
having count(*) >= 10 and count(distinct j.customer_id) >= 5
   and count(distinct e.handyman_id) >= 3;

revoke all on public.fairprice_labour_proposals from public, anon, authenticated;

create or replace function public.admin_list_fairprice_labour_proposals()
returns table (
  service_category_id uuid, service_name text, city_key text, urgency text,
  low_zar integer, high_zar integer, job_count integer,
  approved_low_zar integer, approved_high_zar integer
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  select p.service_category_id, s.name, p.city_key, p.urgency, p.low_zar, p.high_zar,
         p.job_count, r.low_zar, r.high_zar
  from public.fairprice_labour_proposals p
  join public.service_categories s on s.id = p.service_category_id
  left join public.fairprice_labour_ranges r
    on (r.service_category_id, r.city_key, r.urgency) = (p.service_category_id, p.city_key, p.urgency)
  where (r.low_zar, r.high_zar) is distinct from (p.low_zar, p.high_zar)
  order by s.name, p.city_key, p.urgency;
end;
$$;

create or replace function public.admin_approve_fairprice_labour_range(
  p_service uuid, p_city text, p_urgency text, p_low integer, p_high integer, p_count integer
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  insert into public.fairprice_labour_ranges as r
    (service_category_id, city_key, urgency, low_zar, high_zar, job_count, approved_by)
  select p.service_category_id, p.city_key, p.urgency, p.low_zar, p.high_zar, p.job_count, auth.uid()
  from public.fairprice_labour_proposals p
  where (p.service_category_id, p.city_key, p.urgency, p.low_zar, p.high_zar, p.job_count)
      = (p_service, p_city, p_urgency, p_low, p_high, p_count)
  on conflict (service_category_id, city_key, urgency) do update
    set low_zar = excluded.low_zar, high_zar = excluded.high_zar,
        job_count = excluded.job_count, approved_by = excluded.approved_by, approved_at = now();

  if not found then
    raise exception 'The proposal changed. Refresh the list and review it again.';
  end if;
end;
$$;

create or replace function public.get_fairprice_labour_guidance(
  p_service text, p_city text, p_suburb text, p_urgency text
)
returns table (low_zar integer, high_zar integer, hourly_zar integer, area text)
language sql stable security definer set search_path = ''
as $$
  with service as (
    select s.id from public.service_categories s where s.active and s.name = p_service
  ), approved as (
    select r.low_zar, r.high_zar, null::integer as hourly_zar, btrim(p_city) as area
    from public.fairprice_labour_ranges r join service s on s.id = r.service_category_id
    where r.city_key = lower(btrim(p_city)) and r.urgency = p_urgency
  ), catalogue as (
    select null::integer as low_zar, null::integer as high_zar,
           case when p_urgency = 'emergency' then round(f.hourly_rate_zar * f.emergency_multiplier)::integer
                else f.hourly_rate_zar end as hourly_zar,
           f.region as area
    from public.fairprice_catalogue f join service s on s.id = f.service_category_id
    where f.active and not f.illustrative and f.complexity = 'standard'
      and f.hourly_rate_zar > 0 and nullif(btrim(p_city), '') is not null
      and lower(btrim(f.region)) in (nullif(lower(btrim(p_suburb)), ''), lower(btrim(p_city)), 'south africa')
    order by case lower(btrim(f.region))
               when lower(btrim(p_suburb)) then 0 when lower(btrim(p_city)) then 1 else 2
             end, f.updated_at desc, f.id
    limit 1
  )
  select * from approved
  union all
  select * from catalogue where not exists (select 1 from approved);
$$;

revoke all on function public.admin_list_fairprice_labour_proposals() from public, anon, authenticated;
revoke all on function public.admin_approve_fairprice_labour_range(uuid, text, text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.get_fairprice_labour_guidance(text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_list_fairprice_labour_proposals() to authenticated;
grant execute on function public.admin_approve_fairprice_labour_range(uuid, text, text, integer, integer, integer) to authenticated;
grant execute on function public.get_fairprice_labour_guidance(text, text, text, text) to anon, authenticated;

commit;
