begin;

alter table public.customer_job_ratings add column if not exists comment text
  check (char_length(comment) <= 500);
alter table public.customer_job_ratings add column if not exists comment_hidden boolean not null default false;
create index if not exists customer_job_ratings_handyman_recent
  on public.customer_job_ratings (handyman_id, created_at desc);

create table if not exists public.handyman_customer_ratings (
  job_id uuid primary key references public.jobs(id),
  handyman_id uuid not null references public.profiles(id),
  customer_id uuid not null references public.profiles(id),
  stars integer not null check (stars between 1 and 5),
  comment text check (char_length(comment) <= 500),
  comment_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.handyman_customer_ratings enable row level security;
revoke all on public.handyman_customer_ratings from public, anon, authenticated;
create index if not exists handyman_customer_ratings_customer_recent
  on public.handyman_customer_ratings (customer_id, created_at desc);

create or replace function public.submit_booking_review(p_job_id uuid, p_stars integer, p_comment text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_customer uuid;
  v_handyman uuid;
  v_comment text := nullif(btrim(p_comment), '');
  v_stars integer;
begin
  if p_stars is null or p_stars not between 1 and 5 or char_length(v_comment) > 500 then
    raise exception 'Choose one to five stars and keep the review within 500 characters.';
  end if;
  select j.customer_id, o.handyman_id into v_customer, v_handyman
  from public.jobs j join public.job_offers o on o.job_id = j.id and o.status = 'accepted'
  where j.id = p_job_id and j.status = 'completed'
    and auth.uid() in (j.customer_id, o.handyman_id)
  order by o.created_at desc, o.id desc limit 1;

  if not found then
    raise exception 'This booking is unavailable for review.' using errcode = '42501';
  end if;
  if auth.uid() = v_customer then
    insert into public.customer_job_ratings(job_id, customer_id, handyman_id, stars, comment)
    values(p_job_id, v_customer, v_handyman, p_stars, v_comment)
    on conflict (job_id) do nothing;
    select stars into v_stars from public.customer_job_ratings where job_id = p_job_id;
  else
    insert into public.handyman_customer_ratings(job_id, customer_id, handyman_id, stars, comment)
    values(p_job_id, v_customer, v_handyman, p_stars, v_comment)
    on conflict (job_id) do nothing;
    select stars into v_stars from public.handyman_customer_ratings where job_id = p_job_id;
  end if;
  return v_stars;
end;
$$;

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
    'photo_path', case when p_role = 'handyman' then v_person::text || '/profile' end,
    'average', round(avg(stars), 1), 'count', count(*),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object(
      'stars', stars, 'comment', comment, 'month', reviewed_month, 'service', service
    ) order by created_at desc, job_id desc), '[]'::jsonb) from recent)
  ) into v_result from ratings;
  return v_result;
end;
$$;

create or replace function public.get_offer_review_summaries(p_offer_ids uuid[])
returns table (offer_id uuid, average numeric, review_count bigint)
language sql stable security definer set search_path = '' as $$
  select o.id, round(avg(r.stars), 1), count(r.job_id)
  from public.job_offers o join public.jobs j on j.id = o.job_id
  left join public.customer_job_ratings r on r.handyman_id = o.handyman_id
  where o.id = any(p_offer_ids) and j.customer_id = auth.uid()
  group by o.id;
$$;

create or replace function public.get_handyman_customer_rating_details(p_job_id uuid)
returns table (job_title text, customer_name text, stars integer)
language sql stable security definer set search_path = '' as $$
  select j.title, nullif(split_part(btrim(p.full_name), ' ', 1), ''), r.stars
  from public.jobs j join public.profiles p on p.id = j.customer_id
  left join public.handyman_customer_ratings r on r.job_id = j.id
  where j.id = p_job_id and j.status = 'completed'
    and exists (select 1 from public.job_offers o where o.job_id = j.id
      and o.handyman_id = auth.uid() and o.status = 'accepted');
$$;

revoke all on function public.submit_booking_review(uuid, integer, text),
  public.get_booking_review_profile(text, uuid), public.get_handyman_customer_rating_details(uuid),
  public.get_offer_review_summaries(uuid[])
  from public, anon, authenticated;
grant execute on function public.submit_booking_review(uuid, integer, text),
  public.get_booking_review_profile(text, uuid), public.get_handyman_customer_rating_details(uuid),
  public.get_offer_review_summaries(uuid[])
  to authenticated;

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

notify pgrst, 'reload schema';
commit;
