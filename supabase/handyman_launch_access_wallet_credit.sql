-- Apply after the Access Wallet, verification, customer job payments, and
-- platform revenue migrations. Admin can start the promotion from Platform revenue.
begin;

create table if not exists public.handyman_launch_credit_campaign (
  id boolean primary key default true check (id),
  starts_at timestamptz,
  reserved_count integer not null default 0 check (reserved_count between 0 and 500)
);

insert into public.handyman_launch_credit_campaign (id)
values (true)
on conflict (id) do nothing;

create table if not exists public.handyman_launch_credit_awards (
  slot integer primary key check (slot between 1 and 500),
  handyman_id uuid unique references public.profiles (id) on delete set null,
  registered_at timestamptz not null,
  granted_at timestamptz,
  spent_zar integer not null default 0 check (spent_zar between 0 and 100),
  check (granted_at is not null or spent_zar = 0)
);

alter table public.handyman_launch_credit_campaign enable row level security;
alter table public.handyman_launch_credit_awards enable row level security;
revoke all on public.handyman_launch_credit_campaign from public, anon, authenticated;
revoke all on public.handyman_launch_credit_awards from public, anon, authenticated;
grant select on public.handyman_launch_credit_awards to authenticated;

drop policy if exists "Handymen can see their launch credit" on public.handyman_launch_credit_awards;
create policy "Handymen can see their launch credit"
  on public.handyman_launch_credit_awards for select to authenticated
  using (handyman_id = auth.uid());

alter table public.handyman_access_wallet_transactions
  add column if not exists promotional_amount_zar integer not null default 0
  check (promotional_amount_zar between 0 and amount_zar);

create or replace function public.reserve_handyman_launch_credit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reserved_count integer;
begin
  if tg_op = 'UPDATE' then
    if old.email_confirmed_at is not null then return new; end if;
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = new.id and p.role = 'handyman'
  ) then
    return new;
  end if;

  -- Serialize reservations and exclude accounts created before launch.
  select c.reserved_count into v_reserved_count
  from public.handyman_launch_credit_campaign c
  where c.id = true and c.starts_at <= new.created_at
    and c.starts_at <= new.email_confirmed_at and c.reserved_count < 500
  for update;

  if not found or exists (
    select 1 from public.handyman_launch_credit_awards a where a.handyman_id = new.id
  ) then
    return new;
  end if;

  insert into public.handyman_launch_credit_awards (slot, handyman_id, registered_at)
  values (v_reserved_count + 1, new.id, new.email_confirmed_at);

  update public.handyman_launch_credit_campaign
  set reserved_count = v_reserved_count + 1
  where id = true;

  return new;
end;
$$;

revoke all on function public.reserve_handyman_launch_credit() from public, anon, authenticated;

-- PostgreSQL runs same-event triggers in name order. The existing
-- on_auth_user_created trigger sets up the profile before this one on insert.
drop trigger if exists reserve_handyman_launch_credit_on_signup on auth.users;
create trigger reserve_handyman_launch_credit_on_signup
  after insert or update of email_confirmed_at on auth.users
  for each row when (new.email_confirmed_at is not null)
  execute function public.reserve_handyman_launch_credit();

create or replace function public.grant_handyman_launch_credit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.handyman_launch_credit_awards a
    where a.handyman_id = new.id and a.granted_at is null
  ) then
    return new;
  end if;

  insert into public.handyman_access_wallets (handyman_id, balance_zar)
  values (new.id, 0)
  on conflict (handyman_id) do nothing;

  -- Job completion also takes the wallet lock before recording promotional spend.
  perform 1 from public.handyman_access_wallets where handyman_id = new.id for update;

  update public.handyman_launch_credit_awards
  set granted_at = now()
  where handyman_id = new.id and granted_at is null;

  if not found then return new; end if;

  update public.handyman_access_wallets
  set balance_zar = balance_zar + 100, updated_at = now()
  where handyman_id = new.id;

  insert into public.handyman_access_wallet_transactions (
    handyman_id, transaction_type, direction, amount_zar,
    promotional_amount_zar, status, description, posted_at
  ) values (
    new.id, 'admin_adjustment', 'credit', 100, 100, 'posted', 'HGO sign-up bonus', now()
  );

  return new;
end;
$$;

revoke all on function public.grant_handyman_launch_credit() from public, anon, authenticated;

drop trigger if exists grant_handyman_launch_credit_on_approval on public.profiles;
create trigger grant_handyman_launch_credit_on_approval
  after update of verification_status on public.profiles
  for each row when (
    new.role = 'handyman' and new.verification_status = 'approved'
    and old.verification_status is distinct from new.verification_status
  )
  execute function public.grant_handyman_launch_credit();

create or replace function public.record_handyman_launch_credit_spend()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_spent integer;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'posted' then return new; end if;
  end if;

  select a.spent_zar into v_spent
  from public.handyman_launch_credit_awards a
  where a.handyman_id = new.handyman_id and a.granted_at is not null and a.spent_zar < 100
  for update;

  if not found then return new; end if;

  new.promotional_amount_zar := least(100 - v_spent, new.amount_zar);
  update public.handyman_launch_credit_awards
  set spent_zar = v_spent + new.promotional_amount_zar
  where handyman_id = new.handyman_id;

  return new;
end;
$$;

revoke all on function public.record_handyman_launch_credit_spend() from public, anon, authenticated;

-- Commission collected from a verified top-up uses commission_carryforward_debit.
-- Only current-job debits spend promotional credit.
drop trigger if exists record_handyman_launch_credit_spend on public.handyman_access_wallet_transactions;
create trigger record_handyman_launch_credit_spend
  before insert or update of status on public.handyman_access_wallet_transactions
  for each row when (
    new.status = 'posted' and new.direction = 'debit'
    and new.transaction_type = 'commission_debit' and new.job_id is not null
  )
  execute function public.record_handyman_launch_credit_spend();

create or replace function public.handyman_launch_credit_is_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.handyman_launch_credit_campaign
    where id = true and starts_at <= now() and reserved_count < 500
  );
$$;

revoke all on function public.handyman_launch_credit_is_open() from public;
grant execute on function public.handyman_launch_credit_is_open() to anon, authenticated;

create or replace function public.admin_handyman_launch_credit_status()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Only an administrator can view this promotion.' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'starts_at', c.starts_at,
      'reserved_count', c.reserved_count,
      'awarded_count', totals.awarded_count,
      'spent_zar', totals.spent_zar
    )
    from public.handyman_launch_credit_campaign c
    cross join (
      select count(granted_at) as awarded_count, coalesce(sum(spent_zar), 0) as spent_zar
      from public.handyman_launch_credit_awards
    ) totals
    where c.id = true
  );
end;
$$;

revoke all on function public.admin_handyman_launch_credit_status() from public, anon, authenticated;
grant execute on function public.admin_handyman_launch_credit_status() to authenticated;

create or replace function public.admin_start_handyman_launch_credit()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Only an administrator can start this promotion.' using errcode = '42501';
  end if;

  update public.handyman_launch_credit_campaign
  set starts_at = clock_timestamp()
  where id = true and starts_at is null;
end;
$$;

revoke all on function public.admin_start_handyman_launch_credit() from public, anon, authenticated;
grant execute on function public.admin_start_handyman_launch_credit() to authenticated;

-- Keep existing revenue categories and report redeemed promotion credit on its own.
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
    select e.id, e.completed_at as occurred_at, 'platform_commission'::text as kind,
           e.commission_amount_zar::numeric as amount_zar,
           e.job_id, p.payment_reference as reference
    from public.handyman_earnings e
    join public.customer_job_payments p on p.job_id = e.job_id and p.status = 'paid'
    where e.payment_method = 'platform'
      and e.status in ('held', 'available', 'paid', 'disputed')
      and e.commission_amount_zar > 0 and e.completed_at >= v_start and e.completed_at < v_end

    union all

    select w.id, w.posted_at, entry.kind, entry.amount_zar::numeric, w.job_id, w.payment_reference
    from public.handyman_access_wallet_transactions w
    cross join lateral (
      values
        ('wallet_commission', w.amount_zar - w.promotional_amount_zar),
        ('promotional_commission', w.promotional_amount_zar)
    ) as entry(kind, amount_zar)
    where w.transaction_type in ('commission_debit', 'commission_carryforward_debit')
      and w.direction = 'debit' and w.status = 'posted'
      and w.posted_at >= v_start and w.posted_at < v_end
      and entry.amount_zar > 0

    union all

    select p.id, p.processed_at, 'instant_withdrawal_fee', p.fee_amount_zar::numeric, null::uuid, p.transfer_reference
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
           coalesce(sum(amount_zar) filter (where kind = 'promotional_commission'), 0) as promotional_commission,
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
