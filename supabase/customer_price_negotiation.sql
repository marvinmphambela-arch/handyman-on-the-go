-- Apply before deploying the price negotiation UI.
begin;

grant select (customer_offer_zar), insert (customer_offer_zar) on public.jobs to authenticated;

create table if not exists public.job_offer_customer_counters (
  offer_id uuid primary key references public.job_offers(id) on delete cascade,
  amount_zar integer not null check (amount_zar > 0)
);
alter table public.job_offer_customer_counters enable row level security;
revoke all on public.job_offer_customer_counters from public, anon, authenticated;
grant select on public.job_offer_customer_counters to authenticated;

drop policy if exists "Booking participants can read customer counters" on public.job_offer_customer_counters;
create policy "Booking participants can read customer counters"
on public.job_offer_customer_counters for select to authenticated
using (exists (
  select 1 from public.job_offers o join public.jobs j on j.id = o.job_id
  where o.id = job_offer_customer_counters.offer_id and (o.handyman_id = auth.uid() or j.customer_id = auth.uid())
));

create or replace function public.counter_handyman_offer(
  p_offer_id uuid, p_expected_amount_zar integer, p_counter_amount_zar integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking public.jobs%rowtype;
  offer public.job_offers%rowtype;
begin
  if auth.uid() is null or p_counter_amount_zar is null or p_counter_amount_zar <= 0 then
    raise exception 'Enter a positive whole-rand counteroffer.';
  end if;
  select j.* into booking
  from public.jobs j join public.job_offers o on o.job_id = j.id
  where o.id = p_offer_id and j.customer_id = auth.uid()
  for update of j;
  if not found or booking.status <> 'open' or booking.safety_review_pending is true then
    raise exception 'This booking is no longer accepting counteroffers.';
  end if;
  select * into offer from public.job_offers
  where id = p_offer_id and job_id = booking.id for update;
  if not found or offer.status not in ('pending', 'countered')
    or offer.amount_zar is distinct from p_expected_amount_zar then
    raise exception 'The handyman updated this offer. Refresh and check the price.';
  end if;
  insert into public.job_offer_customer_counters (offer_id, amount_zar)
  values (p_offer_id, p_counter_amount_zar)
  on conflict (offer_id) do update set amount_zar = excluded.amount_zar;
end;
$$;

-- A handyman's revised quote supersedes the outstanding counter, even
-- when they respond at the same amount. Decisions also clear the counter.
create or replace function public.clear_customer_counter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.job_offer_customer_counters where offer_id = new.id;
  return new;
end;
$$;

drop trigger if exists clear_customer_counter on public.job_offers;
create trigger clear_customer_counter
after update of amount_zar, status on public.job_offers
for each row execute function public.clear_customer_counter();

-- Lock the price being accepted, then reuse the existing booking transition.
create or replace function public.accept_handyman_offer_at_price(
  p_offer_id uuid, p_expected_amount_zar integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job_id uuid;
  v_price integer;
begin
  select j.id into v_job_id
  from public.jobs j join public.job_offers o on o.job_id = j.id
  where o.id = p_offer_id and j.customer_id = auth.uid()
    and j.safety_review_pending is not true
  for update of j;
  if not found then raise exception 'This offer is unavailable.'; end if;
  select amount_zar into v_price from public.job_offers
  where id = p_offer_id and job_id = v_job_id for update;
  if not found or v_price is distinct from p_expected_amount_zar then
    raise exception 'The handyman updated this offer. Refresh and check the price.';
  end if;
  perform public.accept_handyman_offer(p_offer_id);
end;
$$;

revoke all on function public.counter_handyman_offer(uuid, integer, integer) from public, anon;
revoke all on function public.accept_handyman_offer_at_price(uuid, integer) from public, anon;
revoke all on function public.clear_customer_counter() from public, anon, authenticated;
grant execute on function public.counter_handyman_offer(uuid, integer, integer) to authenticated;
grant execute on function public.accept_handyman_offer_at_price(uuid, integer) to authenticated;

commit;
