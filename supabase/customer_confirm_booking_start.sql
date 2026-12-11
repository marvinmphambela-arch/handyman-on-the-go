-- Apply after shared_notification_events.sql and handyman_start_work.sql.
begin;

alter table public.jobs add column if not exists handyman_arrived_at timestamptz;

create or replace function public.guard_customer_confirmed_booking_start()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'in_progress'::public.job_status
     and old.status is distinct from new.status
     and (old.status <> 'confirmed'::public.job_status
       or old.handyman_arrived_at is null
       or auth.uid() is distinct from old.customer_id) then
    raise exception 'The customer must confirm the handyman has arrived before work can start.';
  end if;

  if new.status = 'open'::public.job_status
     and old.status is distinct from new.status then
    new.handyman_arrived_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_customer_confirmed_booking_start on public.jobs;
create trigger guard_customer_confirmed_booking_start before update of status on public.jobs
for each row execute function public.guard_customer_confirmed_booking_start();

create or replace function public.handyman_request_booking_start(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_job public.jobs%rowtype;
  v_offer_id uuid;
begin
  if v_actor is null then raise exception 'You must be signed in.'; end if;

  select * into v_job from public.jobs where id = p_job_id for update;
  select id into v_offer_id from public.job_offers
  where job_id = p_job_id and handyman_id = v_actor and status = 'accepted'::public.offer_status;

  if v_offer_id is null or v_job.status <> 'confirmed'::public.job_status
     or v_job.handyman_en_route_at is null then
    raise exception 'Only the selected handyman can request a start after marking themselves as on the way.';
  end if;
  if v_job.handyman_arrived_at is not null then return; end if;

  update public.jobs set handyman_arrived_at = now() where id = p_job_id;
  insert into public.notifications (
    recipient_id, recipient_role, actor_id, job_id, notification_type, title, message, event_key
  ) values (
    v_job.customer_id, 'customer', v_actor, p_job_id, 'handyman_arrival_requested',
    'Confirm your handyman has arrived',
    'Your handyman reported arriving. Confirm the start when you are together.',
    'handyman_arrival_requested:' || v_offer_id::text
  ) on conflict (event_key) where event_key is not null do nothing;
end;
$$;

create or replace function public.customer_confirm_booking_start(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_job public.jobs%rowtype;
  v_handyman_id uuid;
  v_offer_id uuid;
begin
  if v_actor is null then raise exception 'You must be signed in.'; end if;

  select * into v_job from public.jobs where id = p_job_id for update;
  if not found or v_job.customer_id is distinct from v_actor then
    raise exception 'Only the customer who booked this job can confirm its start.';
  end if;
  if v_job.status = 'in_progress'::public.job_status then return; end if;
  if v_job.status <> 'confirmed'::public.job_status or v_job.handyman_arrived_at is null then
    raise exception 'There is no arrival to confirm for this booking.';
  end if;

  select id, handyman_id into v_offer_id, v_handyman_id from public.job_offers
  where job_id = p_job_id and status = 'accepted'::public.offer_status;
  if v_offer_id is null then raise exception 'This booking has no selected handyman.'; end if;

  update public.jobs set status = 'in_progress'::public.job_status where id = p_job_id;
  insert into public.notifications (
    recipient_id, recipient_role, actor_id, job_id, notification_type, title, message, event_key
  ) values (
    v_handyman_id, 'handyman', v_actor, p_job_id, 'customer_confirmed_start',
    'Customer confirmed the start', 'Your customer confirmed your arrival. The job is now in progress.',
    'customer_confirmed_start:' || v_offer_id::text
  ) on conflict (event_key) where event_key is not null do nothing;
end;
$$;

revoke all on function public.handyman_start_booking_work(uuid) from public, anon, authenticated;
revoke all on function public.guard_customer_confirmed_booking_start() from public, anon, authenticated;
revoke all on function public.handyman_request_booking_start(uuid) from public, anon, authenticated;
revoke all on function public.customer_confirm_booking_start(uuid) from public, anon, authenticated;
grant execute on function public.handyman_request_booking_start(uuid) to authenticated;
grant execute on function public.customer_confirm_booking_start(uuid) to authenticated;

commit;
