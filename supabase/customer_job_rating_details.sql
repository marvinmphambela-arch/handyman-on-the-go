begin;

create or replace function public.get_customer_job_rating_details(p_job_id uuid)
returns table (job_title text, handyman_name text, stars integer)
language sql stable security definer set search_path = ''
as $$
  select j.title, p.full_name, r.stars
  from public.jobs j
  join lateral (
    select offer.handyman_id
    from public.job_offers offer
    where offer.job_id = j.id and offer.status = 'accepted'
    order by offer.created_at desc, offer.id desc
    limit 1
  ) o on true
  left join public.profiles p on p.id = o.handyman_id
  left join public.customer_job_ratings r on r.job_id = j.id and r.customer_id = j.customer_id
  where j.id = p_job_id and j.customer_id = auth.uid() and j.status = 'completed';
$$;

revoke all on function public.get_customer_job_rating_details(uuid) from public, anon, authenticated;
grant execute on function public.get_customer_job_rating_details(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
