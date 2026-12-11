begin;

create or replace function public.get_fairprice_labour_guidance(
  p_service text, p_city text, p_suburb text, p_urgency text, p_province text
)
returns table (low_zar integer, high_zar integer, hourly_zar integer, area text)
language sql stable security definer set search_path = ''
as $$
  with service as (
    select s.id from public.service_categories s where s.active and s.name = p_service
  ), approved as (
    select r.low_zar, r.high_zar, null::integer as hourly_zar, btrim(p_city) as area
    from public.fairprice_labour_ranges r join service s on s.id = r.service_category_id
    where r.city_key = lower(btrim(p_city)) and r.urgency = p_urgency
  ), catalogue as (
    select null::integer as low_zar, null::integer as high_zar,
           case when p_urgency = 'emergency' then round(f.hourly_rate_zar * f.emergency_multiplier)::integer
                else f.hourly_rate_zar end as hourly_zar,
           f.region as area
    from public.fairprice_catalogue f join service s on s.id = f.service_category_id
    where f.active and not f.illustrative and f.complexity = 'standard'
      and f.hourly_rate_zar > 0 and nullif(btrim(p_city), '') is not null
      and lower(btrim(f.region)) in (nullif(lower(btrim(p_suburb)), ''), lower(btrim(p_city)),
        nullif(lower(btrim(p_province)), ''), 'south africa')
    order by case lower(btrim(f.region))
               when lower(btrim(p_suburb)) then 0 when lower(btrim(p_city)) then 1
               when lower(btrim(p_province)) then 2 else 3
             end, f.updated_at desc, f.id
    limit 1
  )
  select * from approved
  union all
  select * from catalogue where not exists (select 1 from approved);
$$;

revoke all on function public.get_fairprice_labour_guidance(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.get_fairprice_labour_guidance(text, text, text, text, text)
  to anon, authenticated;

commit;
