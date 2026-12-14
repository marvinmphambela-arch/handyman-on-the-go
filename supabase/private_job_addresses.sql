begin;

create or replace function public.get_private_job_addresses(p_job_ids uuid[])
returns table (job_id uuid, street_address text)
language sql stable security definer set search_path = ''
as $$
  select j.id, j.street_address
  from public.jobs j
  where j.id = any(p_job_ids)
    and (
      j.customer_id = auth.uid()
      or (j.status in ('confirmed', 'in_progress')
          and public.handyman_has_accepted_booking(j.id))
    );
$$;

revoke all on function public.get_private_job_addresses(uuid[])
  from public, anon, authenticated;
grant execute on function public.get_private_job_addresses(uuid[])
  to authenticated;

-- A table-wide grant would override the column restrictions.
revoke select on public.jobs from public, anon, authenticated;
revoke select (street_address, latitude, longitude) on public.jobs
  from public, anon, authenticated;

grant select (
  id, customer_id, service_category_id, title, description, suburb, city, province,
  customer_offer_zar, urgency, status, created_at, payment_method,
  handyman_en_route_at, handyman_arrived_at, cancellation_reason,
  cancellation_compensation_zar, replacement_handyman_decision
) on public.jobs to authenticated;

notify pgrst, 'reload schema';

commit;
