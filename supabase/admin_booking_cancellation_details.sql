-- Read cancellation details for a page of admin job search results.
begin;

create or replace function public.admin_get_booking_cancellations(p_job_ids uuid[])
returns table (
  job_id uuid,
  cancellation_reason text,
  cancellation_compensation_zar integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_hgo_admin() then
    raise exception 'Only an administrator can view booking cancellations.' using errcode = '42501';
  end if;

  if cardinality(p_job_ids) > 100 then
    raise exception 'Select no more than 100 jobs at a time.';
  end if;

  return query
  select j.id, j.cancellation_reason, j.cancellation_compensation_zar
  from public.jobs j
  where j.id = any(p_job_ids) and j.status = 'cancelled'::public.job_status;
end;
$$;

revoke all on function public.admin_get_booking_cancellations(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_get_booking_cancellations(uuid[]) to authenticated;

commit;
