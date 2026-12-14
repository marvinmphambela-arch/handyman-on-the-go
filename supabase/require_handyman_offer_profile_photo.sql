begin;

create or replace function public.require_handyman_offer_profile_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'rejected' or new.status <> 'pending' then
      return new;
    end if;
  end if;

  perform 1
  from storage.objects
  where bucket_id = 'handyman-profile-photos'
    and name = new.handyman_id::text || '/profile'
  for key share;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'handyman_offer_profile_photo_required';
  end if;

  return new;
end;
$$;

revoke all on function public.require_handyman_offer_profile_photo() from public, anon, authenticated;

drop trigger if exists require_handyman_offer_profile_photo on public.job_offers;
create trigger require_handyman_offer_profile_photo
before insert or update of status on public.job_offers
for each row execute function public.require_handyman_offer_profile_photo();

commit;
