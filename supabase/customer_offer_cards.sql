begin;

create or replace function public.get_customer_offer_profiles(p_job_ids uuid[])
returns table (offer_id uuid, handyman_name text, identity_verified boolean)
language sql stable security definer set search_path = ''
as $$
  select o.id, nullif(split_part(btrim(p.full_name), ' ', 1), ''),
         coalesce(p.verification_status = 'approved', false)
  from public.jobs j
  join public.job_offers o on o.job_id = j.id
  join public.profiles p on p.id = o.handyman_id and p.role = 'handyman'
  where j.id = any(p_job_ids) and j.customer_id = auth.uid();
$$;

revoke all on function public.get_customer_offer_profiles(uuid[]) from public, anon, authenticated;
grant execute on function public.get_customer_offer_profiles(uuid[]) to authenticated;

create or replace function public.get_customer_job_search(p_job_id uuid)
returns table (job_status text, matched_at_posting boolean, offers jsonb)
language sql stable security definer set search_path = ''
as $$
  select j.status::text,
         exists (
           select 1 from public.notifications n
           where n.job_id = j.id
             and n.notification_type = 'new_matching_job'
             and n.recipient_role = 'handyman'
         ),
         coalesce((
           select jsonb_agg(jsonb_build_object(
             'id', o.id,
             'amount_zar', o.amount_zar,
             'estimated_arrival_minutes', o.estimated_arrival_minutes,
             'message', o.message,
             'handyman_name', profile.handyman_name,
             'identity_verified', profile.identity_verified
           ) order by o.created_at, o.id)
           from public.job_offers o
           left join public.get_customer_offer_profiles(array[j.id]) profile on profile.offer_id = o.id
           where o.job_id = j.id and o.status in ('pending', 'countered')
             and j.status = 'open'
         ), '[]'::jsonb)
  from public.jobs j
  where j.id = p_job_id and j.customer_id = auth.uid();
$$;

revoke all on function public.get_customer_job_search(uuid) from public, anon, authenticated;
grant execute on function public.get_customer_job_search(uuid) to authenticated;

commit;
