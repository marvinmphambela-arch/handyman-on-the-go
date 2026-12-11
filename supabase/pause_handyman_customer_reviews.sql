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
  where j.id = p_job_id and j.status = 'completed' and j.customer_id = auth.uid()
  order by o.created_at desc, o.id desc limit 1;

  if not found then
    raise exception 'This booking is unavailable for review.' using errcode = '42501';
  end if;

  insert into public.customer_job_ratings(job_id, customer_id, handyman_id, stars, comment)
  values(p_job_id, v_customer, v_handyman, p_stars, v_comment)
  on conflict (job_id) do nothing;
  select stars into v_stars from public.customer_job_ratings where job_id = p_job_id;
  return v_stars;
end;
$$;
