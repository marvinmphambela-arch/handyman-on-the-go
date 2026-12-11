begin;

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
             'message', o.message
           ) order by o.created_at, o.id)
           from public.job_offers o
           where o.job_id = j.id and o.status in ('pending', 'countered')
             and j.status = 'open'
         ), '[]'::jsonb)
  from public.jobs j
  where j.id = p_job_id and j.customer_id = auth.uid();
$$;

revoke all on function public.get_customer_job_search(uuid) from public, anon, authenticated;
grant execute on function public.get_customer_job_search(uuid) to authenticated;

commit;
