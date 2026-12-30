-- Apply after admin_account_management.sql, live_booking_payments.sql and
-- handyman_launch_access_wallet_credit.sql.
-- Start the pilot and set its budget in Admin > Platform revenue.
begin;

create table if not exists public.handyman_referral_campaign (
  id boolean primary key default true check (id),
  starts_at timestamptz,
  budget_zar integer not null default 0,
  credited_zar integer not null default 0,
  check (credited_zar >= 0 and budget_zar >= credited_zar)
);

insert into public.handyman_referral_campaign (id) values (true)
on conflict (id) do nothing;

create table if not exists public.handyman_referral_links (
  handyman_id uuid primary key references public.profiles(id) on delete cascade,
  code uuid not null unique default gen_random_uuid(),
  unspent_credit_zar integer not null default 0 check (unspent_credit_zar >= 0)
);

create table if not exists public.handyman_referrals (
  referred_handyman_id uuid primary key references public.profiles(id) on delete cascade,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null,
  credited_at timestamptz,
  qualifying_job_id uuid references public.jobs(id) on delete set null,
  check (referred_handyman_id <> referrer_id)
);

create index if not exists handyman_referrals_referrer_joined_idx
  on public.handyman_referrals (referrer_id, joined_at desc);

alter table public.handyman_referral_campaign enable row level security;
alter table public.handyman_referral_links enable row level security;
alter table public.handyman_referrals enable row level security;
revoke all on public.handyman_referral_campaign, public.handyman_referral_links,
  public.handyman_referrals from public, anon, authenticated;

create or replace function public.capture_handyman_referral()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := new.raw_user_meta_data ->> 'handyman_referral_code';
begin
  if new.raw_user_meta_data ->> 'role' is distinct from 'handyman'
    or v_code is null
    or v_code !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
    return new;
  end if;

  insert into public.handyman_referrals (referred_handyman_id, referrer_id, joined_at)
  select new.id, link.handyman_id, new.created_at
  from public.handyman_referral_links link
  join public.profiles inviter on inviter.id = link.handyman_id
  join public.profiles newcomer on newcomer.id = new.id
  join public.handyman_referral_campaign campaign on campaign.id = true
  where link.code = v_code::uuid and link.handyman_id <> new.id
    and inviter.role = 'handyman' and inviter.account_status = 'active'
    and newcomer.role = 'handyman' and new.created_at >= campaign.starts_at
  on conflict (referred_handyman_id) do nothing;

  return new;
end;
$$;

-- The existing on_auth_user_created trigger creates the profile first.
drop trigger if exists register_handyman_referral_on_signup on auth.users;
create trigger register_handyman_referral_on_signup
  after insert on auth.users for each row
  execute function public.capture_handyman_referral();

create or replace function public.handyman_referral_qualifying_job(
  p_handyman_id uuid, p_joined_at timestamptz
)
returns table (job_id uuid, completed_at timestamptz)
language sql stable set search_path = ''
as $$
  select earnings.job_id, earnings.completed_at
  from public.handyman_earnings earnings
  join public.jobs job on job.id = earnings.job_id
  join public.customer_job_payments payment on payment.job_id = job.id
    and payment.customer_id = job.customer_id
    and payment.handyman_id = earnings.handyman_id
    and payment.amount_zar = earnings.labour_amount_zar
  where earnings.handyman_id = p_handyman_id and earnings.completed_at >= p_joined_at
    and earnings.payment_method = 'platform' and earnings.status in ('held', 'available', 'paid')
    and job.status = 'completed' and job.payment_method = 'platform' and not job.safety_review_pending
    and payment.status = 'paid' and payment.currency = 'ZAR' and payment.verified_live_at is not null
  order by earnings.completed_at, earnings.job_id
  limit 1;
$$;

create or replace function public.credit_handyman_referrals(p_referrer_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  reward_zar constant integer := 50;
  v_slots integer;
  v_awarded_ids uuid[];
  v_credit_zar integer;
begin
  if not exists (
    select 1 from public.handyman_referrals referral
    join public.profiles referrer on referrer.id = referral.referrer_id
    where referral.referrer_id = p_referrer_id and referral.credited_at is null
      and referrer.role = 'handyman' and referrer.account_status = 'active'
  ) then
    return;
  end if;

  -- Lock the campaign before selecting awards so concurrent requests share the same cap.
  select (budget_zar - credited_zar) / reward_zar into v_slots
  from public.handyman_referral_campaign
  where id = true and starts_at is not null
  for update;
  if coalesce(v_slots, 0) < 1 then return; end if;

  with eligible as (
    select referral.referred_handyman_id, booking.job_id
    from public.handyman_referrals referral
    join public.profiles newcomer on newcomer.id = referral.referred_handyman_id
    join auth.users newcomer_auth on newcomer_auth.id = newcomer.id
    cross join lateral public.handyman_referral_qualifying_job(newcomer.id, referral.joined_at) booking
    where referral.referrer_id = p_referrer_id and referral.credited_at is null
      and newcomer.role = 'handyman' and newcomer.account_status = 'active'
      and newcomer.verification_status = 'approved' and newcomer_auth.email_confirmed_at is not null
    order by booking.completed_at, referral.referred_handyman_id
    limit v_slots
  ), awarded as (
    update public.handyman_referrals referral
    set credited_at = now(), qualifying_job_id = eligible.job_id
    from eligible
    where referral.referred_handyman_id = eligible.referred_handyman_id and referral.credited_at is null
    returning referral.referred_handyman_id
  )
  select array_agg(referred_handyman_id) into v_awarded_ids from awarded;

  if v_awarded_ids is null then return; end if;
  v_credit_zar := cardinality(v_awarded_ids) * reward_zar;

  insert into public.handyman_access_wallets (handyman_id, balance_zar)
  values (p_referrer_id, v_credit_zar)
  on conflict (handyman_id) do update
  set balance_zar = handyman_access_wallets.balance_zar + excluded.balance_zar, updated_at = now();

  update public.handyman_referral_links
  set unspent_credit_zar = unspent_credit_zar + v_credit_zar
  where handyman_id = p_referrer_id;

  insert into public.handyman_access_wallet_transactions (
    handyman_id, transaction_type, direction, amount_zar, promotional_amount_zar,
    status, payment_reference, description, posted_at
  )
  select p_referrer_id, 'admin_adjustment', 'credit', reward_zar, reward_zar,
    'posted', 'hgo-referral-' || awarded_id, 'HGO referral credit', now()
  from unnest(v_awarded_ids) as awarded_id;

  update public.handyman_referral_campaign set credited_zar = credited_zar + v_credit_zar
  where id = true;
end;
$$;

create or replace function public.join_handyman_referrals()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'handyman' and account_status = 'active'
  ) then
    raise exception 'An active handyman account is required.' using errcode = '42501';
  end if;

  insert into public.handyman_referral_links (handyman_id)
  values (auth.uid()) on conflict (handyman_id) do nothing;
end;
$$;

create or replace function public.handyman_referral_dashboard()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_handyman_id uuid := auth.uid();
begin
  if not exists (
    select 1 from public.profiles
    where id = v_handyman_id and role = 'handyman' and account_status = 'active'
  ) then
    return null;
  end if;

  -- Retry eligible awards if the customer's completion follow-up was interrupted.
  perform public.credit_handyman_referrals(v_handyman_id);

  return (
    select jsonb_build_object(
      'code', link.code,
      'state', case
        when campaign.starts_at is null then 'not_started'
        when campaign.budget_zar - campaign.credited_zar < 50 then 'paused'
        else 'open'
      end,
      'joined_count', totals.joined_count,
      'credited_count', totals.credited_count,
      'activity', activity.items
    )
    from public.handyman_referral_campaign campaign
    left join public.handyman_referral_links link on link.handyman_id = v_handyman_id
    cross join lateral (
      select count(*) as joined_count, count(credited_at) as credited_count
      from public.handyman_referrals where referrer_id = v_handyman_id
    ) totals
    cross join lateral (
      select coalesce(jsonb_agg(
        jsonb_build_object('joined_at', recent.joined_at, 'status', recent.status)
        order by recent.joined_at desc
      ), '[]'::jsonb) as items
      from (
        select referral.joined_at,
          case
            when referral.credited_at is not null then 'credited'
            when newcomer.verification_status is distinct from 'approved'
              or newcomer_auth.email_confirmed_at is null then 'signed_up'
            when exists (
              select 1 from public.handyman_referral_qualifying_job(newcomer.id, referral.joined_at)
            ) then 'qualified'
            else 'verified'
          end as status
        from public.handyman_referrals referral
        join public.profiles newcomer on newcomer.id = referral.referred_handyman_id
        join auth.users newcomer_auth on newcomer_auth.id = newcomer.id
        where referral.referrer_id = v_handyman_id
        order by referral.joined_at desc, referral.referred_handyman_id
        limit 20
      ) recent
    ) activity
    where campaign.id = true
  );
end;
$$;

-- Run after the completion RPC commits, in a separate transaction from job accounting.
create or replace function public.credit_referral_after_job(p_job_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_referrer_id uuid;
begin
  select referral.referrer_id into v_referrer_id
  from public.jobs job
  join public.handyman_earnings earnings on earnings.job_id = job.id
  join public.handyman_referrals referral on referral.referred_handyman_id = earnings.handyman_id
  where job.id = p_job_id and job.customer_id = auth.uid() and job.status = 'completed'
    and earnings.payment_method = 'platform' and referral.credited_at is null;

  if found then perform public.credit_handyman_referrals(v_referrer_id); end if;
end;
$$;

create or replace function public.record_handyman_referral_credit_spend()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_balance integer;
  v_spend integer;
begin
  if tg_op = 'UPDATE' and old.status = 'posted' then return new; end if;
  if new.promotional_amount_zar >= new.amount_zar then return new; end if;

  select unspent_credit_zar into v_balance
  from public.handyman_referral_links
  where handyman_id = new.handyman_id and unspent_credit_zar > 0
  for update;
  if not found then return new; end if;

  v_spend := least(v_balance, new.amount_zar - new.promotional_amount_zar);
  update public.handyman_referral_links
  set unspent_credit_zar = unspent_credit_zar - v_spend
  where handyman_id = new.handyman_id;
  new.promotional_amount_zar := new.promotional_amount_zar + v_spend;
  return new;
end;
$$;

-- PostgreSQL runs this after the launch-credit trigger on the same ledger row.
drop trigger if exists record_handyman_referral_credit_spend on public.handyman_access_wallet_transactions;
create trigger record_handyman_referral_credit_spend
  before insert or update of status on public.handyman_access_wallet_transactions
  for each row when (
    new.status = 'posted' and new.direction = 'debit'
    and new.transaction_type = 'commission_debit' and new.job_id is not null
  )
  execute function public.record_handyman_referral_credit_spend();

create or replace function public.admin_handyman_referral_status()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'starts_at', campaign.starts_at, 'budget_zar', campaign.budget_zar,
      'credited_zar', campaign.credited_zar,
      'participants', (select count(*) from public.handyman_referral_links),
      'referrals', (select count(*) from public.handyman_referrals)
    )
    from public.handyman_referral_campaign campaign where campaign.id = true
  );
end;
$$;

create or replace function public.admin_set_handyman_referral_budget(p_budget_zar integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;

  update public.handyman_referral_campaign
  set budget_zar = p_budget_zar, starts_at = coalesce(starts_at, clock_timestamp())
  where id = true and p_budget_zar >= credited_zar
    and (starts_at is not null or p_budget_zar >= 50);

  if not found then
    raise exception 'Enter at least R50 to start and keep the budget at or above the credit already issued.'
      using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.capture_handyman_referral(),
  public.handyman_referral_qualifying_job(uuid, timestamptz), public.credit_handyman_referrals(uuid),
  public.record_handyman_referral_credit_spend() from public, anon, authenticated;

revoke all on function public.join_handyman_referrals(), public.handyman_referral_dashboard(),
  public.credit_referral_after_job(uuid), public.admin_handyman_referral_status(),
  public.admin_set_handyman_referral_budget(integer) from public, anon, authenticated;

grant execute on function public.join_handyman_referrals(), public.handyman_referral_dashboard(),
  public.credit_referral_after_job(uuid), public.admin_handyman_referral_status(),
  public.admin_set_handyman_referral_budget(integer) to authenticated;

commit;
