begin;

create or replace function public.reset_replacement_choice_on_cancellation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from new.status then
    new.replacement_handyman_decision := case
      when old.status = 'open' then 'declined'
      else 'not_offered'
    end;
  end if;
  return new;
end;
$$;

create or replace function public.require_open_job_for_offer()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status in ('pending', 'countered') then
    -- Offer revisions already hold the offer row lock. Fail fast if a
    -- booking or cancellation holds the job lock and needs that offer row.
    perform 1 from public.jobs j
    where j.id = new.job_id and j.status = 'open'
    for share nowait;
    if not found then
      raise exception 'This request is no longer accepting offers.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.require_open_job_for_offer() from public, anon, authenticated;

drop trigger if exists require_open_job_for_offer on public.job_offers;
create trigger require_open_job_for_offer
before insert or update on public.job_offers
for each row execute function public.require_open_job_for_offer();

create or replace function public.cancel_customer_open_request(p_job_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  -- Updating the job acquires the same row lock as offer acceptance.
  update public.jobs j
  set status = 'cancelled',
      cancellation_reason = 'Customer cancelled before accepting an offer.',
      cancellation_compensation_zar = 0
  where j.id = p_job_id and j.customer_id = auth.uid() and j.status = 'open';

  if not found then
    raise exception 'This request is no longer open or is unavailable. Check its latest status in your account.';
  end if;

  update public.job_offers
  set status = 'withdrawn'
  where job_id = p_job_id and status in ('pending', 'countered');
end;
$$;

revoke all on function public.cancel_customer_open_request(uuid) from public, anon, authenticated;
grant execute on function public.cancel_customer_open_request(uuid) to authenticated;

commit;
