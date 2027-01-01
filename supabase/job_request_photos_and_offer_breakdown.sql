-- Apply before deploying the customer photo and offer breakdown UI.
-- Apply require_job_request_photos_and_offer_breakdown.sql after deployment.
begin;

alter table public.job_offers
  add column if not exists callout_fee_zar integer,
  add column if not exists labour_amount_zar integer;

alter table public.job_offers drop constraint if exists job_offers_price_breakdown;
alter table public.job_offers add constraint job_offers_price_breakdown check (
  (callout_fee_zar is null and labour_amount_zar is null)
  or (
    callout_fee_zar is not null and callout_fee_zar >= 0
    and labour_amount_zar is not null and labour_amount_zar >= 0
    and amount_zar > 0 and amount_zar >= callout_fee_zar::bigint + labour_amount_zar
    and message is not null and char_length(message) between 1 and 500
    and message ~ '[^[:space:]]'
  )
);

grant select (callout_fee_zar, labour_amount_zar),
      insert (callout_fee_zar, labour_amount_zar),
      update (callout_fee_zar, labour_amount_zar)
on public.job_offers to authenticated;

-- Keep legacy photo paths. New uploads use <job_uuid>/<customer_uuid>/<file>.
-- The reference prevents removal of an object once attached to a request.
alter table public.job_photos
  add column if not exists storage_object_id uuid references storage.objects(id) on delete restrict;

create index if not exists job_photos_storage_object_idx
  on public.job_photos (storage_object_id) where storage_object_id is not null;

create or replace function public.can_stage_job_request_photo(p_path text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or split_part(p_path, '/', 2) is distinct from auth.uid()::text
     or p_path !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[^/]+/[^/]+\.(jpg|png|webp)$' then
    return false;
  end if;

  return exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'customer' and p.account_status = 'active'
  ) and not exists (
    select 1 from public.jobs j where j.id = split_part(p_path, '/', 1)::uuid
  );
end;
$$;

revoke all on function public.can_stage_job_request_photo(text) from public, anon, authenticated;
grant execute on function public.can_stage_job_request_photo(text) to authenticated;

drop policy if exists "Customers stage job request photos" on storage.objects;
create policy "Customers stage job request photos" on storage.objects
for insert to authenticated with check (
  bucket_id = 'job-photos' and public.can_stage_job_request_photo(name)
);

drop policy if exists "Customers read their staged job request photos" on storage.objects;
create policy "Customers read their staged job request photos" on storage.objects
for select to authenticated using (
  bucket_id = 'job-photos' and public.can_stage_job_request_photo(name)
);

drop policy if exists "Customers remove their staged job request photos" on storage.objects;
create policy "Customers remove their staged job request photos" on storage.objects
for delete to authenticated using (
  bucket_id = 'job-photos' and public.can_stage_job_request_photo(name)
);

grant insert (id) on public.jobs to authenticated;

create or replace function public.post_customer_job_with_photos(
  p_job_id uuid, p_job jsonb, p_photo_paths text[]
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_job_id uuid;
  v_request public.jobs%rowtype;
  v_photo_count integer;
  v_prefix text := p_job_id::text || '/' || v_customer_id::text || '/';
begin
  if v_customer_id is null or p_job_id is null or jsonb_typeof(p_job) is distinct from 'object' then
    raise exception 'invalid_job_request' using errcode = '22023';
  end if;

  -- Reuse the request ID when the client is unsure whether a prior submission committed.
  if exists (select 1 from public.jobs where id = p_job_id and customer_id = v_customer_id) then
    return p_job_id;
  end if;

  if coalesce(cardinality(p_photo_paths), 0) not between 1 and 4 then
    raise exception 'job_request_photos_required' using errcode = '22023';
  end if;

  v_request := jsonb_populate_record(null::public.jobs, p_job);
  insert into public.jobs (
    id, customer_id, service_category_id, title, description, suburb, city, province,
    street_address, site_type, crew_size, additional_skills, private_site_notes,
    customer_business_id, save_business_site_as, latitude, longitude, urgency, payment_method
  ) values (
    p_job_id, v_customer_id, v_request.service_category_id, v_request.title, v_request.description,
    v_request.suburb, v_request.city, 'Gauteng', v_request.street_address, v_request.site_type,
    coalesce(v_request.crew_size, 1), coalesce(v_request.additional_skills, '{}'), v_request.private_site_notes,
    v_request.customer_business_id, v_request.save_business_site_as, v_request.latitude, v_request.longitude,
    v_request.urgency, v_request.payment_method
  ) on conflict (id) do nothing returning id into v_job_id;

  if v_job_id is null then
    if exists (select 1 from public.jobs where id = p_job_id and customer_id = v_customer_id) then
      return p_job_id;
    end if;
    raise exception 'invalid_job_request' using errcode = '22023';
  end if;

  insert into public.job_photos (job_id, uploaded_by, storage_path, storage_object_id)
  select v_job_id, v_customer_id, photo.name, photo.id
  from storage.objects photo
  where photo.bucket_id = 'job-photos' and photo.name = any(p_photo_paths)
    and starts_with(photo.name, v_prefix)
    and photo.metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
    and (case when photo.metadata->>'size' ~ '^[0-9]{1,8}$'
      then (photo.metadata->>'size')::integer end) between 1 and 10485760;

  get diagnostics v_photo_count = row_count;
  if v_photo_count <> cardinality(p_photo_paths) then
    raise exception 'job_request_photos_required' using errcode = '22023';
  end if;
  return v_job_id;
end;
$$;

revoke all on function public.post_customer_job_with_photos(uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.post_customer_job_with_photos(uuid, jsonb, text[]) to authenticated;

create or replace function public.get_customer_job_search(p_job_id uuid)
returns table (job_status text, matched_at_posting boolean, offers jsonb)
language sql stable security definer set search_path = ''
as $$
  select j.status::text,
         exists (
           select 1 from public.notifications n
           where n.job_id = j.id
             and n.notification_type = 'new_matching_job'
             and n.recipient_role = 'handyman'
         ),
         coalesce((
           select jsonb_agg(jsonb_build_object(
             'id', o.id,
             'amount_zar', o.amount_zar,
             'callout_fee_zar', o.callout_fee_zar,
             'labour_amount_zar', o.labour_amount_zar,
             'estimated_arrival_minutes', o.estimated_arrival_minutes,
             'message', o.message,
             'handyman_name', profile.handyman_name,
             'identity_verified', profile.identity_verified,
             'photo_path', profile.photo_path,
             'rating', jsonb_build_object('average', rating.average, 'review_count', rating.review_count)
           ) order by o.created_at, o.id)
           from public.job_offers o
           left join public.get_customer_offer_details(array[j.id]) profile on profile.offer_id = o.id
           left join lateral (
             select round(avg(r.stars), 1) as average, count(*) as review_count
             from public.customer_job_ratings r where r.handyman_id = o.handyman_id
           ) rating on true
           where o.job_id = j.id and o.status in ('pending', 'countered')
             and j.status = 'open'
         ), '[]'::jsonb)
  from public.jobs j
  where j.id = p_job_id and j.customer_id = auth.uid();
$$;

revoke all on function public.get_customer_job_search(uuid) from public, anon, authenticated;
grant execute on function public.get_customer_job_search(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
