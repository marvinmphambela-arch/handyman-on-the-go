begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-profile-photos', 'customer-profile-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_read_customer_profile_photo(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_name = auth.uid()::text || '/profile'
    or exists (
      select 1
      from public.jobs j join public.job_offers o on o.job_id = j.id
      where p_name = j.customer_id::text || '/profile'
        and j.status in ('confirmed', 'in_progress')
        and o.handyman_id = auth.uid() and o.status = 'accepted'
    );
$$;
revoke all on function public.can_read_customer_profile_photo(text) from public;
grant execute on function public.can_read_customer_profile_photo(text) to authenticated;

drop policy if exists customer_selfie_read on storage.objects;
create policy customer_selfie_read on storage.objects for select to authenticated
using (bucket_id = 'customer-profile-photos' and public.can_read_customer_profile_photo(name));

drop policy if exists customer_selfie_insert on storage.objects;
create policy customer_selfie_insert on storage.objects for insert to authenticated
with check (bucket_id = 'customer-profile-photos' and name = auth.uid()::text || '/profile');

drop policy if exists customer_selfie_update on storage.objects;
create policy customer_selfie_update on storage.objects for update to authenticated
using (bucket_id = 'customer-profile-photos' and name = auth.uid()::text || '/profile')
with check (bucket_id = 'customer-profile-photos' and name = auth.uid()::text || '/profile');

drop policy if exists customer_selfie_delete on storage.objects;
create policy customer_selfie_delete on storage.objects for delete to authenticated
using (bucket_id = 'customer-profile-photos' and name = auth.uid()::text || '/profile');

create or replace function public.get_booking_review_profile(p_role text, p_context_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_person uuid;
  v_name text;
  v_verified boolean;
  v_result jsonb;
begin
  if p_role = 'handyman' then
    select o.handyman_id into v_person
    from public.job_offers o join public.jobs j on j.id = o.job_id
    where o.id = p_context_id and j.customer_id = auth.uid();
  elsif p_role = 'customer' then
    select j.customer_id into v_person
    from public.jobs j
    where j.id = p_context_id and j.status in ('confirmed', 'in_progress', 'completed')
      and exists (select 1 from public.job_offers o where o.job_id = j.id
        and o.handyman_id = auth.uid() and o.status = 'accepted');
  end if;
  if v_person is null then return null; end if;

  select nullif(split_part(btrim(full_name), ' ', 1), ''),
         coalesce(verification_status = 'approved', false)
  into v_name, v_verified from public.profiles where id = v_person;

  with ratings as (
    select r.job_id, r.stars, r.comment, r.comment_hidden, r.created_at
      from public.customer_job_ratings r where p_role = 'handyman' and r.handyman_id = v_person
    union all
    select r.job_id, r.stars, r.comment, r.comment_hidden, r.created_at
      from public.handyman_customer_ratings r where p_role = 'customer' and r.customer_id = v_person
  ), recent as (
    select r.stars, case when not r.comment_hidden then r.comment end as comment,
           to_char(r.created_at at time zone 'Africa/Johannesburg', 'Mon YYYY') as reviewed_month,
           c.name as service, r.created_at, r.job_id
    from ratings r join public.jobs j on j.id = r.job_id
    left join public.service_categories c on c.id = j.service_category_id
    order by r.created_at desc, r.job_id desc limit 5
  )
  select jsonb_build_object(
    'name', v_name, 'verified', p_role = 'handyman' and v_verified,
    'photo_path', case
      when p_role = 'handyman' then v_person::text || '/profile'
      when public.can_read_customer_profile_photo(v_person::text || '/profile')
        and exists (select 1 from storage.objects
          where bucket_id = 'customer-profile-photos' and name = v_person::text || '/profile')
        then v_person::text || '/profile'
    end,
    'average', round(avg(stars), 1), 'count', count(*),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object(
      'stars', stars, 'comment', comment, 'month', reviewed_month, 'service', service
    ) order by created_at desc, job_id desc), '[]'::jsonb) from recent)
  ) into v_result from ratings;
  return v_result;
end;
$$;

commit;
