begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('transport-vehicle-photos', 'transport-vehicle-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create table if not exists public.transport_vehicle_profiles (
  handyman_id uuid primary key references public.profiles(id) on delete cascade,
  vehicle_type text not null check (vehicle_type in ('Bakkie', 'Van', 'Truck')),
  make_model text not null check (char_length(btrim(make_model)) between 2 and 80),
  payload_kg integer not null check (payload_kg between 1 and 40000),
  crew_size integer not null check (crew_size between 1 and 50),
  registration text not null check (registration ~ '^[A-Z0-9][A-Z0-9 -]{1,19}$'),
  photo_path text not null
);

create table if not exists public.transport_offer_vehicles (
  offer_id uuid primary key references public.job_offers(id) on delete cascade,
  vehicle_type text not null,
  make_model text not null,
  payload_kg integer not null,
  crew_size integer not null,
  registration text not null,
  photo_path text not null,
  loading_included boolean not null,
  disposal_included boolean
);

alter table public.transport_vehicle_profiles enable row level security;
alter table public.transport_offer_vehicles enable row level security;
revoke all on public.transport_vehicle_profiles, public.transport_offer_vehicles from public, anon, authenticated;
grant select on public.transport_vehicle_profiles to authenticated;

drop policy if exists "Read own transport vehicle profile" on public.transport_vehicle_profiles;
create policy "Read own transport vehicle profile" on public.transport_vehicle_profiles
for select to authenticated using (handyman_id = auth.uid());

alter table public.job_offers add column if not exists transport_loading_included boolean;
alter table public.job_offers add column if not exists transport_disposal_included boolean;
grant update (transport_loading_included, transport_disposal_included) on public.job_offers to authenticated;

create or replace function public.can_read_transport_vehicle_photo(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and (
    split_part(p_path, '/', 1) = auth.uid()::text or public.is_hgo_admin()
    or exists (
      select 1 from public.transport_offer_vehicles v
      join public.job_offers o on o.id = v.offer_id
      join public.jobs j on j.id = o.job_id
      where v.photo_path = p_path and j.customer_id = auth.uid()
    )
  );
$$;

drop policy if exists "Read relevant transport vehicle photos" on storage.objects;
create policy "Read relevant transport vehicle photos" on storage.objects
for select to authenticated using (
  bucket_id = 'transport-vehicle-photos' and public.can_read_transport_vehicle_photo(name)
);

-- Upload a new immutable object for each photo, so old offers retain their image.
drop policy if exists "Upload own transport vehicle photo" on storage.objects;
create policy "Upload own transport vehicle photo" on storage.objects
for insert to authenticated with check (
  bucket_id = 'transport-vehicle-photos'
  and name ~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}[.](jpg|png|webp)$')
  and exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'handyman'
      and p.services && array['Rubble Removal', 'Small House & Office Moves']
  )
);

create or replace function public.save_transport_vehicle_profile(
  p_vehicle_type text, p_make_model text, p_payload_kg integer, p_crew_size integer,
  p_registration text, p_photo_path text
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'handyman'
      and p.services && array['Rubble Removal', 'Small House & Office Moves']
  ) then
    raise exception 'Save a transport service in your profile first.' using errcode = '42501';
  end if;

  if split_part(p_photo_path, '/', 1) is distinct from auth.uid()::text or not exists (
    select 1 from storage.objects s
    where s.bucket_id = 'transport-vehicle-photos' and s.name = p_photo_path
  ) then
    raise exception 'Upload a photo of your vehicle.';
  end if;

  insert into public.transport_vehicle_profiles (
    handyman_id, vehicle_type, make_model, payload_kg, crew_size, registration, photo_path
  ) values (
    auth.uid(), p_vehicle_type, btrim(p_make_model), p_payload_kg, p_crew_size,
    upper(btrim(p_registration)), p_photo_path
  )
  on conflict (handyman_id) do update set
    vehicle_type = excluded.vehicle_type, make_model = excluded.make_model,
    payload_kg = excluded.payload_kg, crew_size = excluded.crew_size,
    registration = excluded.registration, photo_path = excluded.photo_path;
end;
$$;

create or replace function public.snapshot_transport_offer_vehicle()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  service_name text;
  vehicle public.transport_vehicle_profiles%rowtype;
begin
  if new.handyman_id is distinct from auth.uid() or new.status <> 'pending' then
    return new;
  end if;

  select c.name into service_name
  from public.jobs j join public.service_categories c on c.id = j.service_category_id
  where j.id = new.job_id;
  if service_name is null or service_name not in ('Rubble Removal', 'Small House & Office Moves') then
    return new;
  end if;

  select * into vehicle from public.transport_vehicle_profiles where handyman_id = new.handyman_id;
  if not found then
    raise exception 'transport_vehicle_profile_required';
  end if;

  if new.transport_loading_included is null
    or (service_name = 'Rubble Removal' and new.transport_disposal_included is null) then
    raise exception 'transport_quote_details_required';
  end if;

  insert into public.transport_offer_vehicles (
    offer_id, vehicle_type, make_model, payload_kg, crew_size, registration, photo_path,
    loading_included, disposal_included
  ) values (
    new.id, vehicle.vehicle_type, vehicle.make_model, vehicle.payload_kg, vehicle.crew_size,
    vehicle.registration, vehicle.photo_path, new.transport_loading_included,
    case when service_name = 'Rubble Removal' then new.transport_disposal_included end
  )
  on conflict (offer_id) do update set
    vehicle_type = excluded.vehicle_type, make_model = excluded.make_model,
    payload_kg = excluded.payload_kg, crew_size = excluded.crew_size,
    registration = excluded.registration, photo_path = excluded.photo_path,
    loading_included = excluded.loading_included, disposal_included = excluded.disposal_included;

  return new;
end;
$$;

drop trigger if exists snapshot_transport_offer_vehicle on public.job_offers;
create trigger snapshot_transport_offer_vehicle
after insert or update of amount_zar, message, estimated_arrival_minutes, transport_loading_included, transport_disposal_included
on public.job_offers for each row execute function public.snapshot_transport_offer_vehicle();

create or replace function public.get_transport_offer_vehicles(p_offer_id uuid, p_job_id uuid default null)
returns table (
  offer_id uuid, vehicle_type text, make_model text, payload_kg integer, crew_size integer,
  registration text, photo_path text, loading_included boolean, disposal_included boolean
)
language sql stable security definer set search_path = ''
as $$
  select v.offer_id, v.vehicle_type, v.make_model, v.payload_kg, v.crew_size,
    case when public.is_hgo_admin() or (
      j.customer_id = auth.uid() and o.status = 'accepted' and j.status::text in ('confirmed', 'in_progress', 'completed')
    ) then v.registration end,
    v.photo_path, v.loading_included, v.disposal_included
  from public.transport_offer_vehicles v
  join public.job_offers o on o.id = v.offer_id
  join public.jobs j on j.id = o.job_id
  where ((p_offer_id is not null and v.offer_id = p_offer_id)
      or (p_offer_id is null and p_job_id is not null and j.id = p_job_id and public.is_hgo_admin()))
    and (j.customer_id = auth.uid() or public.is_hgo_admin());
$$;

revoke all on function public.can_read_transport_vehicle_photo(text),
  public.save_transport_vehicle_profile(text, text, integer, integer, text, text),
  public.snapshot_transport_offer_vehicle(), public.get_transport_offer_vehicles(uuid, uuid)
from public, anon, authenticated;
grant execute on function public.can_read_transport_vehicle_photo(text),
  public.save_transport_vehicle_profile(text, text, integer, integer, text, text),
  public.get_transport_offer_vehicles(uuid, uuid)
to authenticated;

notify pgrst, 'reload schema';
commit;
