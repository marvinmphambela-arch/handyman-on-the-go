begin;

create or replace function public.booking_travel_compensation(
  p_status public.job_status, p_en_route_at timestamptz, p_checked_at timestamptz
)
returns integer
language sql stable set search_path = ''
as $$
  select case
    when p_status = 'confirmed' and p_checked_at >= p_en_route_at + interval '5 minutes'
      then coalesce((select cancellation_callout_fee_zar from public.platform_settings where id = true), 250)
    else 0
  end;
$$;

revoke all on function public.booking_travel_compensation(public.job_status, timestamptz, timestamptz)
  from public, anon, authenticated;

create or replace function public.preview_customer_booking_cancellation(p_job_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_fee integer;
begin
  select public.booking_travel_compensation(j.status, j.handyman_en_route_at, statement_timestamp())
    into v_fee
  from public.jobs j
  where j.id = p_job_id and j.customer_id = auth.uid()
    and j.status in ('confirmed', 'in_progress');

  if not found then
    raise exception 'This booking is unavailable for cancellation.';
  end if;

  return v_fee;
end;
$$;

create or replace function public.cancel_customer_booking(
  p_job_id uuid,
  p_reason text,
  p_expected_fee integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_status public.job_status;
  v_en_route_at timestamptz;
  v_fee integer := 0;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in to cancel a booking.';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception 'Please choose a reason for cancelling.';
  end if;

  select customer_id, status, handyman_en_route_at
    into v_customer_id, v_status, v_en_route_at
  from public.jobs
  where id = p_job_id
  for update;

  if not found then raise exception 'This booking could not be found.'; end if;
  if v_customer_id <> auth.uid() then
    raise exception 'Only the customer who created this booking can cancel it.';
  end if;
  if v_status not in ('confirmed'::public.job_status, 'in_progress'::public.job_status) then
    raise exception 'This booking cannot be cancelled in its current status.';
  end if;

  v_fee := public.booking_travel_compensation(v_status, v_en_route_at, clock_timestamp());
  if p_expected_fee is not null and p_expected_fee <> v_fee then
    raise exception 'The travel compensation changed. Review the updated amount before confirming.'
      using errcode = 'HG001';
  end if;

  update public.jobs
  set status = 'cancelled'::public.job_status,
      cancellation_reason = left(btrim(p_reason), 1000),
      cancellation_compensation_zar = v_fee
  where id = p_job_id
    and customer_id = auth.uid()
    and status = v_status;

  if not found then raise exception 'The booking changed before cancellation. Please refresh and try again.'; end if;
  return v_fee;
end;
$$;

create or replace function public.cancel_customer_booking(p_job_id uuid, p_reason text)
returns integer
language sql security definer set search_path = ''
as $$
  select public.cancel_customer_booking(p_job_id, p_reason, null::integer);
$$;

revoke all on function public.preview_customer_booking_cancellation(uuid) from public, anon, authenticated;
revoke all on function public.cancel_customer_booking(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.cancel_customer_booking(uuid, text) from public, anon, authenticated;
grant execute on function public.preview_customer_booking_cancellation(uuid) to authenticated;
grant execute on function public.cancel_customer_booking(uuid, text, integer) to authenticated;
grant execute on function public.cancel_customer_booking(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
