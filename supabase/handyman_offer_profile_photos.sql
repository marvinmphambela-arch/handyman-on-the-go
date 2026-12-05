begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('handyman-profile-photos', 'handyman-profile-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.can_read_handyman_profile_photo(p_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and (
    p_path = auth.uid()::text || '/profile'
    or exists (
      select 1 from public.job_offers o
      join public.jobs j on j.id = o.job_id
      where j.customer_id = auth.uid() and p_path = o.handyman_id::text || '/profile'
    )
  );
$$;

revoke all on function public.can_read_handyman_profile_photo(text) from public, anon, authenticated;
grant execute on function public.can_read_handyman_profile_photo(text) to authenticated;

drop policy if exists "Read related handyman profile photo" on storage.objects;
create policy "Read related handyman profile photo" on storage.objects
for select to authenticated using (
  bucket_id = 'handyman-profile-photos' and public.can_read_handyman_profile_photo(name)
);

drop policy if exists "Upload own handyman profile photo" on storage.objects;
create policy "Upload own handyman profile photo" on storage.objects
for insert to authenticated with check (
  bucket_id = 'handyman-profile-photos' and name = auth.uid()::text || '/profile'
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'handyman')
);

drop policy if exists "Replace own handyman profile photo" on storage.objects;
create policy "Replace own handyman profile photo" on storage.objects
for update to authenticated
using (bucket_id = 'handyman-profile-photos' and name = auth.uid()::text || '/profile')
with check (bucket_id = 'handyman-profile-photos' and name = auth.uid()::text || '/profile');

drop policy if exists "Remove own handyman profile photo" on storage.objects;
create policy "Remove own handyman profile photo" on storage.objects
for delete to authenticated using (
  bucket_id = 'handyman-profile-photos' and name = auth.uid()::text || '/profile'
);

create or replace function public.get_customer_offer_details(p_job_ids uuid[])
returns table (offer_id uuid, handyman_name text, identity_verified boolean, photo_path text)
language sql stable security definer set search_path = ''
as $$
  select o.id, nullif(split_part(btrim(p.full_name), ' ', 1), ''),
         coalesce(p.verification_status = 'approved', false), photo.name
  from public.jobs j
  join public.job_offers o on o.job_id = j.id
  join public.profiles p on p.id = o.handyman_id and p.role = 'handyman'
  left join storage.objects photo on photo.bucket_id = 'handyman-profile-photos'
    and photo.name = p.id::text || '/profile'
  where j.id = any(p_job_ids) and j.customer_id = auth.uid();
$$;

revoke all on function public.get_customer_offer_details(uuid[]) from public, anon, authenticated;
grant execute on function public.get_customer_offer_details(uuid[]) to authenticated;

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
             'estimated_arrival_minutes', o.estimated_arrival_minutes,
             'message', o.message,
             'handyman_name', profile.handyman_name,
             'identity_verified', profile.identity_verified,
             'photo_path', profile.photo_path
           ) order by o.created_at, o.id)
           from public.job_offers o
           left join public.get_customer_offer_details(array[j.id]) profile on profile.offer_id = o.id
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
