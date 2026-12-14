begin;

create table if not exists public.customer_job_ratings (
  job_id uuid primary key references public.jobs(id),
  customer_id uuid not null references public.profiles(id),
  handyman_id uuid not null references public.profiles(id),
  stars integer not null check (stars between 1 and 5),
  created_at timestamptz not null default now()
);

alter table public.customer_job_ratings enable row level security;
revoke all on public.customer_job_ratings from public, anon, authenticated;

create or replace function public.get_customer_service_receipt(p_job_id uuid)
returns table (
  handyman_name text, service_amount_zar integer, payment_method text,
  completed_at timestamptz, platform_paid boolean, stars integer
)
language sql stable security definer set search_path = ''
as $$
  select p.full_name, coalesce(e.labour_amount_zar, o.amount_zar),
         coalesce(e.payment_method, j.payment_method), e.completed_at,
         exists (
           select 1 from public.customer_job_payments cp
           where cp.job_id = j.id and cp.customer_id = j.customer_id
             and cp.handyman_id = o.handyman_id and cp.status = 'paid'
             and cp.currency = 'ZAR'
             and cp.amount_zar = coalesce(e.labour_amount_zar, o.amount_zar)
         ),
         r.stars
  from public.jobs j
  join lateral (
    select offer.handyman_id, offer.amount_zar
    from public.job_offers offer
    where offer.job_id = j.id and offer.status = 'accepted'
    order by offer.created_at desc, offer.id desc
    limit 1
  ) o on true
  left join public.profiles p on p.id = o.handyman_id
  left join public.handyman_earnings e on e.job_id = j.id and e.handyman_id = o.handyman_id
  left join public.customer_job_ratings r on r.job_id = j.id and r.customer_id = j.customer_id
  where j.id = p_job_id and j.customer_id = auth.uid() and j.status = 'completed';
$$;

create or replace function public.rate_completed_job(p_job_id uuid, p_stars integer)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_stars integer;
begin
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'Choose a rating from one to five stars.';
  end if;

  insert into public.customer_job_ratings (job_id, customer_id, handyman_id, stars)
  select j.id, j.customer_id, o.handyman_id, p_stars
  from public.jobs j
  join lateral (
    select offer.handyman_id
    from public.job_offers offer
    where offer.job_id = j.id and offer.status = 'accepted'
    order by offer.created_at desc, offer.id desc
    limit 1
  ) o on true
  where j.id = p_job_id and j.customer_id = auth.uid() and j.status = 'completed'
  on conflict (job_id) do nothing
  returning stars into v_stars;

  if not found then
    select r.stars into v_stars from public.customer_job_ratings r
    where r.job_id = p_job_id and r.customer_id = auth.uid();
    if not found then
      raise exception 'This job is unavailable for rating.' using errcode = '42501';
    end if;
  end if;

  return v_stars;
end;
$$;

revoke all on function public.get_customer_service_receipt(uuid) from public, anon, authenticated;
revoke all on function public.rate_completed_job(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_customer_service_receipt(uuid) to authenticated;
grant execute on function public.rate_completed_job(uuid, integer) to authenticated;

notify pgrst, 'reload schema';

commit;
