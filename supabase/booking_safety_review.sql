begin;

alter table public.jobs add column if not exists safety_review_pending boolean not null default false;
grant select (safety_review_pending) on public.jobs to authenticated;

alter table public.support_cases drop constraint if exists support_cases_category_check;
alter table public.support_cases add constraint support_cases_category_check
  check (category in ('booking', 'payment', 'payout', 'account', 'other', 'safety'));

create unique index if not exists support_cases_active_safety_idx on public.support_cases (job_id)
where category = 'safety' and status <> 'resolved';

create or replace function public.report_booking_safety_concern(p_job_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.jobs%rowtype;
  v_case_id uuid;
begin
  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Enter a safety report of up to 3,000 characters.';
  end if;

  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'handyman') then
    raise exception 'Sign in as the booked handyman.' using errcode = '42501';
  end if;

  select j.* into v_job
  from public.jobs j
  where j.id = p_job_id
    and public.handyman_has_accepted_booking(j.id)
  for update;

  if not found or v_job.status not in ('confirmed', 'in_progress') then
    raise exception 'Only the booked handyman can report a concern on an active booking.' using errcode = '42501';
  end if;

  if v_job.safety_review_pending then
    select id into v_case_id from public.support_cases
    where job_id = p_job_id and requester_id = auth.uid() and category = 'safety' and status <> 'resolved';
    if found then return v_case_id; end if;
    raise exception 'This booking is already under review.';
  end if;

  insert into public.support_cases (requester_id, category, subject, job_id)
  values (auth.uid(), 'safety', 'Booking safety concern', p_job_id)
  returning id into v_case_id;

  insert into public.support_messages (case_id, from_support, body)
  values (v_case_id, false, btrim(p_body));

  update public.jobs set safety_review_pending = true where id = p_job_id;

  insert into public.notifications (recipient_id, recipient_role, job_id, notification_type, title, message, event_key)
  values (v_job.customer_id, 'customer', p_job_id, 'booking_under_review',
    'Booking under review', 'HGO is reviewing this booking. Open the booking for updates.',
    'booking_under_review:' || v_case_id::text);

  return v_case_id;
end;
$$;

create or replace function public.guard_booking_safety_review()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.safety_review_pending is distinct from new.safety_review_pending
     and current_user in ('authenticated', 'anon') then
    raise exception 'Only HGO can change a booking review status.' using errcode = '42501';
  end if;

  if old.safety_review_pending
     and (old.status, old.handyman_arrived_at, old.handyman_en_route_at, old.cancellation_compensation_zar)
       is distinct from
         (new.status, new.handyman_arrived_at, new.handyman_en_route_at, new.cancellation_compensation_zar)
     and not (new.status = 'cancelled' and new.safety_review_pending = false and public.is_hgo_admin() is true) then
    raise exception 'This booking is under review. Contact HGO support.' using errcode = 'HG002';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_booking_safety_review on public.jobs;
create trigger guard_booking_safety_review before update on public.jobs
for each row execute function public.guard_booking_safety_review();

create or replace function public.keep_resolved_safety_case_closed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.status := 'resolved';
  return new;
end;
$$;

drop trigger if exists keep_resolved_safety_case_closed on public.support_cases;
create trigger keep_resolved_safety_case_closed before update of status on public.support_cases
for each row when (old.category = 'safety' and old.status = 'resolved')
execute function public.keep_resolved_safety_case_closed();

create or replace function public.release_booking_safety_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.jobs set safety_review_pending = false
  where id = new.job_id and safety_review_pending;
  return new;
end;
$$;

drop trigger if exists release_booking_safety_review on public.support_cases;
create trigger release_booking_safety_review after update of status on public.support_cases
for each row when (new.category = 'safety' and new.status = 'resolved' and old.status <> 'resolved')
execute function public.release_booking_safety_review();

create or replace function public.cancel_booking_after_safety_review(p_case_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job_id uuid;
begin
  if public.is_hgo_admin() is not true then
    raise exception 'Only HGO support can cancel a booking under review.' using errcode = '42501';
  end if;

  select job_id into v_job_id from public.support_cases
  where id = p_case_id and category = 'safety' and status <> 'resolved'
  for update;
  if not found then raise exception 'This safety review has already been closed or is unavailable.'; end if;

  update public.jobs
  set safety_review_pending = false, status = 'cancelled',
      cancellation_reason = 'Cancelled by HGO after booking review',
      cancellation_compensation_zar = 0
  where id = v_job_id and safety_review_pending and status in ('confirmed', 'in_progress');
  if not found then raise exception 'This booking is no longer under review.'; end if;

  perform public.reply_to_support_case(p_case_id, p_body, true);
end;
$$;

create or replace function public.guard_safety_review_payment_checkout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending boolean;
begin
  select safety_review_pending into v_pending from public.jobs where id = new.job_id for update;
  if v_pending then
    raise exception 'This booking is under review. Contact HGO support.' using errcode = 'HG002';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_safety_review_payment_checkout on public.customer_job_payments;
create trigger guard_safety_review_payment_checkout before insert on public.customer_job_payments
for each row when (new.status = 'pending')
execute function public.guard_safety_review_payment_checkout();

revoke all on function public.keep_resolved_safety_case_closed() from public, anon, authenticated;
revoke all on function public.guard_safety_review_payment_checkout() from public, anon, authenticated;
revoke all on function public.report_booking_safety_concern(uuid, text) from public, anon, authenticated;
revoke all on function public.cancel_booking_after_safety_review(uuid, text) from public, anon, authenticated;
revoke all on function public.guard_booking_safety_review() from public, anon, authenticated;
revoke all on function public.release_booking_safety_review() from public, anon, authenticated;
grant execute on function public.report_booking_safety_concern(uuid, text) to authenticated;
grant execute on function public.cancel_booking_after_safety_review(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
