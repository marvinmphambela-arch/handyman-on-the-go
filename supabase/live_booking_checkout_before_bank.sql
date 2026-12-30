-- Apply after live_booking_payments.sql.
-- The optional final argument keeps existing app deployments compatible.
begin;

create or replace function public.reserve_live_booking_checkout(
  p_job_id uuid,
  p_customer_id uuid,
  p_handyman_id uuid,
  p_amount_zar integer,
  p_recipient_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.jobs%rowtype;
  v_payment public.customer_job_payments%rowtype;
  v_id uuid := gen_random_uuid();
begin
  select * into v_job from public.jobs where id = p_job_id for update;
  if not found or v_job.customer_id is distinct from p_customer_id
    or v_job.status::text <> 'in_progress'
    or v_job.payment_method is distinct from 'platform'
    or v_job.safety_review_pending then
    return jsonb_build_object('outcome', 'ineligible');
  end if;

  if not exists (
    select 1 from public.job_offers
    where job_id = p_job_id and status = 'accepted'
      and handyman_id = p_handyman_id and amount_zar = p_amount_zar
  ) then
    return jsonb_build_object('outcome', 'ineligible');
  end if;

  if exists (
    select 1 from public.customer_job_payments
    where job_id = p_job_id and (
      status in ('duplicate_paid', 'refund_required')
      or (status = 'paid' and verified_live_at is null)
      or (status = 'pending' and payment_reference = 'hgo_live_' || replace(p_job_id::text, '-', ''))
    )
  ) then
    return jsonb_build_object('outcome', 'review');
  end if;

  select * into v_payment from public.customer_job_payments
  where job_id = p_job_id and (
    status = 'paid' or (status = 'pending' and payment_reference like 'hgo-booking-live-%')
  );
  if found then
    if v_payment.customer_id <> p_customer_id or v_payment.handyman_id <> p_handyman_id
      or v_payment.amount_zar <> p_amount_zar then
      return jsonb_build_object('outcome', 'review');
    end if;
    return jsonb_build_object(
      'outcome', v_payment.status, 'payment_id', v_payment.id, 'reference', v_payment.payment_reference
    );
  end if;

  insert into public.customer_job_payments (
    id, job_id, customer_id, handyman_id, amount_zar, payment_reference
  ) values (
    v_id, p_job_id, p_customer_id, p_handyman_id, p_amount_zar,
    'hgo-booking-live-' || replace(v_id::text, '-', '')
  ) returning * into v_payment;

  return jsonb_build_object('outcome', 'created', 'payment_id', v_id, 'reference', v_payment.payment_reference);
end;
$$;

revoke all on function public.reserve_live_booking_checkout(uuid, uuid, uuid, integer, text)
  from public, anon, authenticated;
grant execute on function public.reserve_live_booking_checkout(uuid, uuid, uuid, integer, text)
  to service_role;

notify pgrst, 'reload schema';

commit;
