begin;

create or replace function public.admin_search_handyman_payouts(
  p_search text default null,
  p_status text default null,
  p_limit integer default 26,
  p_offset integer default 0
)
returns table (
  payout_id uuid,
  handyman_name text,
  payout_type text,
  payout_status text,
  gross_zar numeric,
  fee_zar numeric,
  net_zar numeric,
  transfer_reference text,
  transfer_status text,
  requested_at timestamptz,
  processed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(p_search), '');
  v_status text := nullif(btrim(p_status), '');
begin
  if auth.uid() is null or public.is_hgo_admin() is not true then
    raise exception 'Only an administrator can view payouts.' using errcode = '42501';
  end if;

  if v_status is not null and v_status not in
    ('requested', 'processing', 'otp', 'paid', 'failed', 'cancelled') then
    raise exception 'Choose a valid payout status.' using errcode = '22023';
  end if;

  return query
  select r.id, p.full_name, r.payout_type, r.status,
         r.gross_amount_zar::numeric, r.fee_amount_zar::numeric, r.net_amount_zar::numeric,
         r.transfer_reference, r.transfer_status, r.requested_at, r.processed_at
  from public.handyman_payout_requests r
  left join public.profiles p on p.id = r.handyman_id
  where (
      v_status is null or r.status = v_status
      or (v_status = 'otp' and r.status = 'processing' and r.transfer_status = 'otp')
    )
    and (
      v_search is null
      or strpos(lower(coalesce(p.full_name, '')), lower(v_search)) > 0
      or strpos(lower(coalesce(r.transfer_reference, '')), lower(v_search)) > 0
    )
  order by r.requested_at desc, r.id desc
  limit greatest(1, least(coalesce(p_limit, 26), 100))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

revoke all on function public.admin_search_handyman_payouts(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.admin_search_handyman_payouts(text, text, integer, integer)
  to authenticated;

commit;
