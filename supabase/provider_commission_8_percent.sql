-- Set the rate used when new job completions are recorded.
begin;

alter table public.platform_financial_settings
  alter column commission_percent set default 8.00;

update public.platform_financial_settings
set commission_percent = 8.00,
    updated_at = now()
where id = true and commission_percent <> 8.00;

do $$
begin
  if not exists (
    select 1 from public.platform_financial_settings
    where id = true and commission_percent = 8.00
  ) then
    raise exception 'The platform financial settings row is missing.';
  end if;
end;
$$;

commit;

select commission_percent as provider_commission_percent,
       round(1000 * commission_percent / 100.0)::integer as commission_on_r1000_zar
from public.platform_financial_settings
where id = true;
