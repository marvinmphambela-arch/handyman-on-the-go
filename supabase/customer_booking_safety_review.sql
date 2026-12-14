-- Run after booking_safety_review.sql.
begin;

create or replace function public.report_booking_safety_concern(p_job_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.jobs%rowtype;
  v_case_id uuid;
  v_role text;
  v_recipient_id uuid;
  v_recipient_role text;
begin
  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Enter a safety report of up to 3,000 characters.';
  end if;

  select role::text into v_role from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('customer', 'handyman') then
    raise exception 'Sign in as a participant in this booking.' using errcode = '42501';
  end if;

  select j.* into v_job
  from public.jobs j
  where j.id = p_job_id
    and (
      (v_role = 'customer' and j.customer_id = auth.uid())
      or (v_role = 'handyman' and public.handyman_has_accepted_booking(j.id))
    )
  for update;

  if not found or v_job.status not in ('confirmed', 'in_progress') then
    raise exception 'Only a participant in an active booking can report a concern.' using errcode = '42501';
  end if;

  if v_job.safety_review_pending then
    select id into v_case_id from public.support_cases
    where job_id = p_job_id and requester_id = auth.uid() and category = 'safety' and status <> 'resolved';
    if found then return v_case_id; end if;
    raise exception 'This booking is already under review. Contact HGO support.' using errcode = 'HG002';
  end if;

  if v_role = 'customer' then
    select handyman_id into v_recipient_id
    from public.job_offers
    where job_id = p_job_id and status = 'accepted'
    order by created_at desc, id
    limit 1;
    v_recipient_role := 'handyman';
  else
    v_recipient_id := v_job.customer_id;
    v_recipient_role := 'customer';
  end if;

  insert into public.support_cases (requester_id, category, subject, job_id)
  values (auth.uid(), 'safety', 'Booking safety concern', p_job_id)
  returning id into v_case_id;

  insert into public.support_messages (case_id, from_support, body)
  values (v_case_id, false, btrim(p_body));

  update public.jobs set safety_review_pending = true where id = p_job_id;

  if v_recipient_id is not null and v_recipient_id <> auth.uid() then
    insert into public.notifications (recipient_id, recipient_role, job_id, notification_type, title, message, event_key)
    values (v_recipient_id, v_recipient_role, p_job_id, 'booking_under_review',
      'Booking under review', 'HGO is reviewing this booking. Open the booking for updates.',
      'booking_under_review:' || v_case_id::text);
  end if;

  return v_case_id;
end;
$$;

commit;
