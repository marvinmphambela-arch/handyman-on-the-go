-- Apply after booking_safety_review, handyman_eight_hour_earning_release,
-- instant_payout_safety_hardening and handyman_weekly_payout_reservation.
begin;

alter table public.customer_job_payments
  add column if not exists verified_live_at timestamptz;

alter table public.handyman_payout_requests
  add column if not exists paystack_domain text check (paystack_domain = 'live');

create unique index if not exists customer_job_payments_pending_live_booking
  on public.customer_job_payments (job_id)
  where status = 'pending' and payment_reference like 'hgo-booking-live-%';

-- A checkout link must only be returned to the customer by the server.
create table if not exists public.live_booking_checkout_links (
  payment_id uuid primary key references public.customer_job_payments(id) on delete cascade,
  authorization_url text not null
);
alter table public.live_booking_checkout_links enable row level security;
revoke all on public.live_booking_checkout_links from public, anon, authenticated;
grant select, insert on public.live_booking_checkout_links to service_role;

create or replace function public.reserve_live_booking_checkout(
  p_job_id uuid,
  p_customer_id uuid,
  p_handyman_id uuid,
  p_amount_zar integer,
  p_recipient_code text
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

  -- Check the same bank recipient the server verified before taking payment.
  perform 1 from public.handyman_bank_accounts
  where handyman_id = p_handyman_id and is_active and paystack_recipient_code = p_recipient_code
  for share;
  if not found then
    return jsonb_build_object('outcome', 'ineligible');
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

-- The server calls this only after Paystack verifies the exact live transaction.
-- Reuse the established payment, duplicate and refund state transitions.
create or replace function public.record_live_booking_payment(p_reference text, p_amount_zar integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.customer_job_payments%rowtype;
  v_job public.jobs%rowtype;
  v_result text;
begin
  select * into v_payment from public.customer_job_payments
  where payment_reference = p_reference
    and payment_reference like 'hgo-booking-live-%'
  for update;
  if not found or v_payment.amount_zar is distinct from p_amount_zar or v_payment.currency <> 'ZAR' then
    raise exception 'Verified live payment does not match the checkout.';
  end if;

  if v_payment.verified_live_at is not null then return v_payment.status; end if;
  select * into v_job from public.jobs where id = v_payment.job_id for update;
  if v_payment.status in ('pending', 'abandoned', 'failed')
    and (v_job.safety_review_pending or v_job.payment_method is distinct from 'platform'
      or v_payment.status = 'failed') then
    update public.customer_job_payments
    set status = 'refund_required', paid_at = now(), updated_at = now()
    where id = v_payment.id;
    v_result := 'refund_required';
  else
    v_result := public.record_verified_customer_job_payment(p_reference, p_amount_zar, 'ZAR');
  end if;

  update public.customer_job_payments set verified_live_at = now() where id = v_payment.id;
  return v_result;
end;
$$;

-- Share release, ownership and funding rules between the balance shown to the
-- handyman and both payout paths. Previously recorded payments stay unclassified.
create or replace view public.booking_payout_earnings as
select
  e.id, e.handyman_id, e.completed_at, e.available_at,
  e.net_earnings_zar - e.paid_out_zar - e.payout_reserved_zar as remaining_zar,
  (p.verified_live_at is not null) as live_funded
from public.handyman_earnings e
join public.jobs j on j.id = e.job_id
join public.customer_job_payments p on p.job_id = e.job_id and p.status = 'paid'
where e.payment_method = 'platform'
  and e.status in ('held', 'available')
  and e.net_earnings_zar > e.paid_out_zar + e.payout_reserved_zar
  and j.status::text = 'completed'
  and (
    p.verified_live_at is null
    or (p.handyman_id = e.handyman_id and p.customer_id = j.customer_id
      and p.amount_zar = e.labour_amount_zar and p.currency = 'ZAR'
      and j.payment_method = 'platform' and not j.safety_review_pending)
  );

revoke all on public.booking_payout_earnings from public, anon, authenticated;
grant select on public.booking_payout_earnings to service_role;

create or replace function public.get_handyman_withdrawable_earnings(p_handyman_id uuid)
returns table (earning_id uuid, remaining_zar integer, completed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.remaining_zar::integer, e.completed_at
  from public.booking_payout_earnings e
  where e.handyman_id = p_handyman_id and not e.live_funded and e.available_at <= now();
$$;

create or replace function public.get_live_booking_withdrawable_zar(p_handyman_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(e.remaining_zar), 0)::bigint
  from public.booking_payout_earnings e
  where e.handyman_id = p_handyman_id and e.live_funded and e.available_at <= now();
$$;

create or replace function public.reserve_booking_earnings_payout(
  p_handyman_id uuid, p_type text, p_amount_zar integer, p_live boolean, p_recipient_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_weekly boolean := p_type = 'weekly';
  v_cutoff timestamptz := date_trunc('week', now(), 'Africa/Johannesburg');
  v_monday date := (v_cutoff at time zone 'Africa/Johannesburg')::date;
  v_bank public.handyman_bank_accounts%rowtype;
  v_gross integer;
  v_remaining integer;
  v_ids uuid[];
  v_earning record;
  v_take integer;
  v_fee_percent numeric;
  v_min_fee numeric;
  v_fee numeric := 0;
  v_request_id uuid;
begin
  if p_handyman_id is null then raise exception 'Please sign in.'; end if;
  if p_type not in ('instant', 'weekly') or p_type is null or p_live is null then
    raise exception 'Invalid payout type.';
  end if;
  if v_weekly and (now() at time zone 'Africa/Johannesburg')::date <> v_monday then
    raise exception 'Weekly payouts can only be reserved on Monday.';
  end if;
  if not v_weekly and (p_amount_zar is null or p_amount_zar <= 0) then
    raise exception 'Enter a valid withdrawal amount.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_handyman_id::text, 0));
  if exists (
    select 1 from public.handyman_payout_requests
    where handyman_id = p_handyman_id and (
      status in ('requested', 'processing')
      or (v_weekly and payout_type = 'weekly' and period_end = v_monday - 1)
    )
  ) then
    if v_weekly then return null; end if;
    raise exception 'You already have a withdrawal being processed.';
  end if;

  select * into v_bank from public.handyman_bank_accounts
  where handyman_id = p_handyman_id and is_active
    and (not v_weekly or nullif(btrim(paystack_recipient_code), '') is not null)
    and (not p_live or paystack_recipient_code = nullif(btrim(p_recipient_code), ''))
  for update;
  if not found then
    if v_weekly then return null; end if;
    raise exception 'Please add and save your payout bank details first.';
  end if;

  with eligible as (
    select e.id, e.completed_at,
      e.net_earnings_zar - e.paid_out_zar - e.payout_reserved_zar as remaining
    from public.handyman_earnings e
    join public.booking_payout_earnings b on b.id = e.id
    where b.handyman_id = p_handyman_id and b.live_funded = p_live
      and b.available_at <= case when v_weekly then v_cutoff else now() end
      and (not v_weekly or p_live or exists (
        select 1 from public.customer_job_payments p
        where p.job_id = e.job_id and p.handyman_id = e.handyman_id and p.status = 'paid'
      ))
    order by e.id
    for update of e
  )
  select array_agg(id order by completed_at, id), coalesce(sum(remaining), 0)
  into v_ids, v_gross from eligible;

  if v_weekly then
    if v_gross <= 0 then return null; end if;
  else
    if v_gross < p_amount_zar then
      raise exception 'You do not have enough eligible earnings for this withdrawal.';
    end if;
    v_gross := p_amount_zar;
    select instant_withdrawal_percent, instant_withdrawal_minimum_fee_zar
    into v_fee_percent, v_min_fee from public.platform_financial_settings where id = true;
    if v_fee_percent is null or v_min_fee is null or v_fee_percent < 0 or v_min_fee < 0 then
      raise exception 'Instant withdrawal pricing is not configured correctly.';
    end if;
    v_fee := greatest(round(v_gross * v_fee_percent / 100.0, 2), v_min_fee);
    if v_fee >= v_gross then
      raise exception 'This withdrawal amount is smaller than the instant withdrawal fee.';
    end if;
  end if;

  insert into public.handyman_payout_requests (
    handyman_id, payout_type, gross_amount_zar, fee_amount_zar, net_amount_zar,
    period_start, period_end, bank_name_snapshot, bank_code_snapshot,
    account_holder_name_snapshot, account_number_last4_snapshot, paystack_recipient_code_snapshot,
    paystack_domain
  ) values (
    p_handyman_id, p_type, v_gross, v_fee, v_gross - v_fee,
    case when v_weekly then v_monday - 7 end, case when v_weekly then v_monday - 1 end,
    v_bank.bank_name, v_bank.bank_code, v_bank.account_holder_name,
    v_bank.account_number_last4, v_bank.paystack_recipient_code,
    case when p_live then 'live' end
  ) returning id into v_request_id;

  v_remaining := v_gross;
  for v_earning in
    select id, net_earnings_zar - paid_out_zar - payout_reserved_zar as remaining
    from public.handyman_earnings where id = any(v_ids) order by completed_at, id
  loop
    exit when v_remaining = 0;
    v_take := least(v_earning.remaining, v_remaining);
    if v_take <= 0 then continue; end if;
    update public.handyman_earnings set payout_reserved_zar = payout_reserved_zar + v_take
    where id = v_earning.id;
    insert into public.handyman_payout_request_earnings (payout_request_id, earning_id, amount_zar)
    values (v_request_id, v_earning.id, v_take);
    v_remaining := v_remaining - v_take;
  end loop;

  if v_remaining <> 0 then raise exception 'Could not reserve the full withdrawal amount.'; end if;
  return jsonb_build_object(
    'payout_request_id', v_request_id, 'gross_amount_zar', v_gross, 'fee_amount_zar', v_fee,
    'net_amount_zar', v_gross - v_fee, 'net_amount_kobo', ((v_gross - v_fee) * 100)::bigint,
    'account_last4', v_bank.account_number_last4
  );
end;
$$;

-- Keep the existing RPC contracts for staging and the single-booking pilot.
create or replace function public.request_instant_handyman_payout(p_amount_zar integer)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.reserve_booking_earnings_payout(auth.uid(), 'instant', p_amount_zar, false, null);
$$;

create or replace function public.reserve_handyman_weekly_payout(p_handyman_id uuid)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select (public.reserve_booking_earnings_payout(p_handyman_id, 'weekly', null, false, null)
    ->> 'payout_request_id')::uuid;
$$;

revoke all on function public.reserve_live_booking_checkout(uuid, uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.record_live_booking_payment(text, integer) from public, anon, authenticated;
revoke all on function public.get_live_booking_withdrawable_zar(uuid) from public, anon, authenticated;
revoke all on function public.reserve_booking_earnings_payout(uuid, text, integer, boolean, text) from public, anon, authenticated;
revoke all on function public.get_handyman_withdrawable_earnings(uuid) from public, anon, authenticated;
revoke all on function public.request_instant_handyman_payout(integer) from public, anon;
revoke all on function public.reserve_handyman_weekly_payout(uuid) from public, anon, authenticated;
grant execute on function public.request_instant_handyman_payout(integer) to authenticated;
grant execute on function public.reserve_handyman_weekly_payout(uuid) to service_role;
grant execute on function public.reserve_live_booking_checkout(uuid, uuid, uuid, integer, text) to service_role;
grant execute on function public.record_live_booking_payment(text, integer) to service_role;
grant execute on function public.get_live_booking_withdrawable_zar(uuid) to service_role;
grant execute on function public.reserve_booking_earnings_payout(uuid, text, integer, boolean, text) to service_role;

commit;
