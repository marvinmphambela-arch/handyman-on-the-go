-- Apply after job_request_photos_and_offer_breakdown.sql and the updated web app.
begin;

create or replace function public.require_customer_job_request_photo()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.customer_id = auth.uid()
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'customer')
    and not exists (
      select 1 from public.job_photos photo
      join storage.objects object on object.id = photo.storage_object_id
      where photo.job_id = new.id and photo.uploaded_by = new.customer_id
        and object.bucket_id = 'job-photos' and object.name = photo.storage_path
    ) then
    raise exception 'job_request_photos_required' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.require_customer_job_request_photo() from public, anon, authenticated;
drop trigger if exists require_customer_job_request_photo on public.jobs;
create constraint trigger require_customer_job_request_photo
after insert on public.jobs deferrable initially deferred
for each row execute function public.require_customer_job_request_photo();

create or replace function public.require_handyman_offer_breakdown()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.callout_fee_zar is not null and new.labour_amount_zar is not null then
    return new;
  end if;

  if tg_op = 'INSERT'
    or (new.status = 'pending' and new.status is distinct from old.status)
    or (new.amount_zar, new.callout_fee_zar, new.labour_amount_zar, new.message, new.estimated_arrival_minutes)
      is distinct from (old.amount_zar, old.callout_fee_zar, old.labour_amount_zar, old.message, old.estimated_arrival_minutes) then
    raise exception 'offer_price_breakdown_required' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.require_handyman_offer_breakdown() from public, anon, authenticated;
drop trigger if exists require_handyman_offer_breakdown on public.job_offers;
create trigger require_handyman_offer_breakdown
before insert or update of status, amount_zar, callout_fee_zar, labour_amount_zar, message, estimated_arrival_minutes
on public.job_offers for each row execute function public.require_handyman_offer_breakdown();

commit;
