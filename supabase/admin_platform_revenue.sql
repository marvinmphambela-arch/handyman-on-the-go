begin;

create or replace function public.admin_platform_revenue(
  p_from date, p_through date, p_limit integer default 50, p_offset integer default 0
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Only an administrator can view platform revenue.' using errcode = '42501';
  end if;
  if p_from is null or p_through is null or p_through < p_from
     or p_limit is null or p_limit not between 1 and 10000
     or p_offset is null or p_offset < 0 then
    raise exception 'Choose a valid reporting period and page.' using errcode = '22023';
  end if;

  v_start := p_from::timestamp at time zone 'Africa/Johannesburg';
  v_end := (p_through + 1)::timestamp at time zone 'Africa/Johannesburg';

  with entries as (
    -- This field is the amount withheld from earnings, including carryforward
    -- recovered here. Wallet contributions are recorded separately below.
    select e.id, e.completed_at as occurred_at, 'platform_commission'::text as kind,
           e.commission_amount_zar::numeric as amount_zar,
           e.job_id, p.payment_reference as reference
    from public.handyman_earnings e
    join public.customer_job_payments p on p.job_id = e.job_id and p.status = 'paid'
    where e.payment_method = 'platform'
      and e.status in ('held', 'available', 'paid', 'disputed')
      and e.commission_amount_zar > 0 and e.completed_at >= v_start and e.completed_at < v_end

    union all

    select w.id, w.posted_at, 'wallet_commission', w.amount_zar::numeric, w.job_id, w.payment_reference
    from public.handyman_access_wallet_transactions w
    where w.transaction_type in ('commission_debit', 'commission_carryforward_debit')
      and w.direction = 'debit' and w.status = 'posted'
      and w.posted_at >= v_start and w.posted_at < v_end

    union all

    select p.id, p.processed_at, 'instant_withdrawal_fee', p.fee_amount_zar, null::uuid, p.transfer_reference
    from public.handyman_payout_requests p
    where p.payout_type = 'instant' and p.status = 'paid' and p.transfer_status = 'success'
      and p.fee_amount_zar > 0 and p.processed_at >= v_start and p.processed_at < v_end

    union all

    select p.id, p.paid_at, case when p.status = 'paid' then 'customer_payment' else 'payment_needs_review' end,
           p.amount_zar::numeric, p.job_id, p.payment_reference
    from public.customer_job_payments p
    where p.status in ('paid', 'refund_required', 'duplicate_paid')
      and p.paid_at >= v_start and p.paid_at < v_end
  ), totals as (
    select count(*) as entry_count,
           coalesce(sum(amount_zar) filter (where kind = 'platform_commission'), 0) as platform_commission,
           coalesce(sum(amount_zar) filter (where kind = 'wallet_commission'), 0) as wallet_commission,
           coalesce(sum(amount_zar) filter (where kind = 'instant_withdrawal_fee'), 0) as instant_withdrawal_fee,
           coalesce(sum(amount_zar) filter (where kind = 'customer_payment'), 0) as customer_payment,
           coalesce(sum(amount_zar) filter (where kind = 'payment_needs_review'), 0) as payment_needs_review
    from entries
  ), page as (
    select * from entries order by occurred_at desc, kind, id limit p_limit offset p_offset
  )
  select jsonb_build_object(
    'totals', to_jsonb(totals),
    'outstanding_commission', (select coalesce(sum(remaining_amount_zar), 0) from public.handyman_commission_carryforwards),
    'entries', (select coalesce(jsonb_agg(to_jsonb(page) order by occurred_at desc, kind, id), '[]'::jsonb) from page)
  )
  into v_result
  from totals;

  return v_result;
end;
$$;

revoke all on function public.admin_platform_revenue(date, date, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_platform_revenue(date, date, integer, integer) to authenticated;
notify pgrst, 'reload schema';

commit;
