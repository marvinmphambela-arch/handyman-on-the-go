begin;

alter table public.jobs
  add column if not exists site_type text
    check (site_type in ('home', 'business')),
  add column if not exists crew_size integer not null default 1
    check (crew_size > 0),
  add column if not exists additional_skills text[] not null default '{}'
    check (cardinality(additional_skills) <= 12),
  add column if not exists private_site_notes text
    check (char_length(private_site_notes) <= 500);

revoke select on public.jobs from public, anon, authenticated;
revoke select (street_address, latitude, longitude, private_site_notes) on public.jobs from public, anon, authenticated;
grant select (
  id, customer_id, service_category_id, title, description, suburb, city, province,
  customer_offer_zar, urgency, status, created_at, payment_method,
  handyman_en_route_at, handyman_arrived_at, cancellation_reason,
  cancellation_compensation_zar, replacement_handyman_decision,
  site_type, crew_size, additional_skills
) on public.jobs to authenticated;
grant insert (site_type, crew_size, additional_skills, private_site_notes) on public.jobs to authenticated;

create or replace function public.get_private_job_details(p_job_ids uuid[])
returns table (job_id uuid, street_address text, private_site_notes text)
language sql stable security definer set search_path = ''
as $$
  select j.id, j.street_address, j.private_site_notes
  from public.jobs j
  where j.id = any(p_job_ids)
    and (
      j.customer_id = auth.uid()
      or (j.status in ('confirmed', 'in_progress')
          and public.handyman_has_accepted_booking(j.id))
    );
$$;

revoke all on function public.get_private_job_details(uuid[]) from public, anon, authenticated;
grant execute on function public.get_private_job_details(uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
