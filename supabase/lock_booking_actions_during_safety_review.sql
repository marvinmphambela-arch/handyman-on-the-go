-- Run after booking_safety_review.sql and in_progress_cancellation_review.sql.
begin;

create or replace function public.guard_safety_review_cancellation_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending boolean;
begin
  select safety_review_pending into v_pending
  from public.jobs where id = new.job_id
  for update;

  if v_pending then
    raise exception 'This booking is under review. Contact HGO support.' using errcode = 'HG002';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_safety_review_cancellation_request() from public, anon, authenticated;

drop trigger if exists guard_safety_review_cancellation_request on public.booking_cancellation_requests;
create trigger guard_safety_review_cancellation_request
before insert on public.booking_cancellation_requests
for each row execute function public.guard_safety_review_cancellation_request();

commit;
