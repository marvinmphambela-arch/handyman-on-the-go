-- Apply after transport_vehicle_profiles.sql and after deploying the four-photo form.
begin;

-- Keep the single photo on old offers without assigning it an unverified angle.
alter table public.transport_vehicle_profiles
  add column if not exists photo_paths text[] check (cardinality(photo_paths) = 4);
alter table public.transport_offer_vehicles
  add column if not exists photo_paths text[] check (cardinality(photo_paths) = 4);

create or replace function public.can_read_transport_vehicle_photo(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and (
    split_part(p_path, '/', 1) = auth.uid()::text or public.is_hgo_admin()
    or exists (
      select 1 from public.transport_offer_vehicles v
      join public.job_offers o on o.id = v.offer_id
      join public.jobs j on j.id = o.job_id
      where (v.photo_path = p_path or p_path = any(v.photo_paths)) and j.customer_id = auth.uid()
    )
  );
$$;

create or replace function public.save_transport_vehicle_profile(
  p_vehicle_type text, p_make_model text, p_payload_kg integer, p_crew_size integer,
  p_registration text, p_photo_paths text[]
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

  if coalesce(cardinality(p_photo_paths), 0) <> 4
    or array_ndims(p_photo_paths) is distinct from 1
    or array_lower(p_photo_paths, 1) is distinct from 1
    or (select count(distinct path) from unnest(p_photo_paths) as paths(path)) <> 4
    or exists (
      select 1 from unnest(p_photo_paths) as paths(path)
      where split_part(path, '/', 1) is distinct from auth.uid()::text
        or not exists (
          select 1 from storage.objects s
          where s.bucket_id = 'transport-vehicle-photos' and s.name = path
        )
    ) then
    raise exception 'Add four different vehicle photos in order: front, back, left side, right side.';
  end if;

  insert into public.transport_vehicle_profiles (
    handyman_id, vehicle_type, make_model, payload_kg, crew_size, registration, photo_path, photo_paths
  ) values (
    auth.uid(), p_vehicle_type, btrim(p_make_model), p_payload_kg, p_crew_size,
    upper(btrim(p_registration)), p_photo_paths[1], p_photo_paths
  )
  on conflict (handyman_id) do update set
    vehicle_type = excluded.vehicle_type, make_model = excluded.make_model,
    payload_kg = excluded.payload_kg, crew_size = excluded.crew_size,
    registration = excluded.registration, photo_path = excluded.photo_path,
    photo_paths = excluded.photo_paths;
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
  if not found or coalesce(cardinality(vehicle.photo_paths), 0) <> 4 then
    raise exception 'transport_vehicle_profile_required';
  end if;

  if new.transport_loading_included is null
    or (service_name = 'Rubble Removal' and new.transport_disposal_included is null) then
    raise exception 'transport_quote_details_required';
  end if;

  insert into public.transport_offer_vehicles (
    offer_id, vehicle_type, make_model, payload_kg, crew_size, registration, photo_path, photo_paths,
    loading_included, disposal_included
  ) values (
    new.id, vehicle.vehicle_type, vehicle.make_model, vehicle.payload_kg, vehicle.crew_size,
    vehicle.registration, vehicle.photo_path, vehicle.photo_paths, new.transport_loading_included,
    case when service_name = 'Rubble Removal' then new.transport_disposal_included end
  )
  on conflict (offer_id) do update set
    vehicle_type = excluded.vehicle_type, make_model = excluded.make_model,
    payload_kg = excluded.payload_kg, crew_size = excluded.crew_size,
    registration = excluded.registration, photo_path = excluded.photo_path, photo_paths = excluded.photo_paths,
    loading_included = excluded.loading_included, disposal_included = excluded.disposal_included;

  return new;
end;
$$;

drop function if exists public.get_transport_offer_vehicles(uuid, uuid);
create or replace function public.get_transport_offer_vehicles(p_offer_id uuid, p_job_id uuid default null)
returns table (
  offer_id uuid, vehicle_type text, make_model text, payload_kg integer, crew_size integer,
  registration text, photo_path text, photo_paths text[], loading_included boolean, disposal_included boolean
)
language sql stable security definer set search_path = ''
as $$
  select v.offer_id, v.vehicle_type, v.make_model, v.payload_kg, v.crew_size,
    case when public.is_hgo_admin() or (
      j.customer_id = auth.uid() and o.status = 'accepted' and j.status::text in ('confirmed', 'in_progress', 'completed')
    ) then v.registration end,
    v.photo_path, v.photo_paths, v.loading_included, v.disposal_included
  from public.transport_offer_vehicles v
  join public.job_offers o on o.id = v.offer_id
  join public.jobs j on j.id = o.job_id
  where ((p_offer_id is not null and v.offer_id = p_offer_id)
      or (p_offer_id is null and p_job_id is not null and j.id = p_job_id and public.is_hgo_admin()))
    and (j.customer_id = auth.uid() or public.is_hgo_admin());
$$;

revoke all on function public.save_transport_vehicle_profile(text, text, integer, integer, text, text),
  public.save_transport_vehicle_profile(text, text, integer, integer, text, text[]),
  public.get_transport_offer_vehicles(uuid, uuid)
from public, anon, authenticated;

grant execute on function public.save_transport_vehicle_profile(text, text, integer, integer, text, text[]),
  public.get_transport_offer_vehicles(uuid, uuid)
to authenticated;

notify pgrst, 'reload schema';
commit;
