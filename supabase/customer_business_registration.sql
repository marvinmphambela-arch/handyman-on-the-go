begin;

create table if not exists public.customer_businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references public.profiles(id),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  billing_email text not null check (char_length(billing_email) <= 254 and billing_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  billing_address text check (char_length(billing_address) <= 500)
);

create table if not exists public.customer_business_sites (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.customer_businesses(id),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  street_address text not null,
  suburb text,
  city text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  unique (business_id, label)
);

alter table public.jobs
  add column if not exists customer_business_id uuid references public.customer_businesses(id),
  add column if not exists save_business_site_as text;

create table if not exists public.customer_business_receipt_details (
  job_id uuid primary key references public.jobs(id),
  business_id uuid not null references public.customer_businesses(id),
  business_name text not null,
  billing_email text not null,
  billing_address text
);

alter table public.customer_businesses enable row level security;
alter table public.customer_business_sites enable row level security;
alter table public.customer_business_receipt_details enable row level security;

revoke all on public.customer_businesses, public.customer_business_sites,
  public.customer_business_receipt_details from public, anon, authenticated;
grant select on public.customer_businesses, public.customer_business_sites,
  public.customer_business_receipt_details to authenticated;
grant insert (name, billing_email, billing_address), update (name, billing_email, billing_address)
  on public.customer_businesses to authenticated;
grant insert (customer_business_id, save_business_site_as), select (customer_business_id)
  on public.jobs to authenticated;

drop policy if exists "Customers read their business" on public.customer_businesses;
create policy "Customers read their business" on public.customer_businesses
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists "Customers register their business" on public.customer_businesses;
create policy "Customers register their business" on public.customer_businesses
  for insert to authenticated with check (
    owner_id = auth.uid() and exists (
      select 1 from public.profiles p where p.id = auth.uid()
        and p.role = 'customer' and p.account_status = 'active'
    )
  );

drop policy if exists "Customers update their business" on public.customer_businesses;
create policy "Customers update their business" on public.customer_businesses
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "Customers read their business sites" on public.customer_business_sites;
create policy "Customers read their business sites" on public.customer_business_sites
  for select to authenticated using (
    exists (select 1 from public.customer_businesses b where b.id = business_id and b.owner_id = auth.uid())
  );

drop policy if exists "Customers read their business receipt details" on public.customer_business_receipt_details;
create policy "Customers read their business receipt details" on public.customer_business_receipt_details
  for select to authenticated using (
    exists (select 1 from public.customer_businesses b where b.id = business_id and b.owner_id = auth.uid())
  );

create or replace function public.record_customer_business_job_details()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_business public.customer_businesses%rowtype;
  v_site_label text := nullif(btrim(new.save_business_site_as), '');
begin
  if new.customer_business_id is null then
    if v_site_label is not null then
      raise exception 'Choose your business before saving a site.';
    end if;
    return new;
  end if;

  select * into v_business from public.customer_businesses b
    where b.id = new.customer_business_id and b.owner_id = new.customer_id
      and b.owner_id = auth.uid();
  if not found or new.site_type is distinct from 'business' then
    raise exception 'Choose a business you own for this business job.';
  end if;

  insert into public.customer_business_receipt_details
    (job_id, business_id, business_name, billing_email, billing_address)
  values (new.id, v_business.id, v_business.name, v_business.billing_email, v_business.billing_address);

  if v_site_label is not null then
    insert into public.customer_business_sites
      (business_id, label, street_address, suburb, city, latitude, longitude)
    values (v_business.id, v_site_label, new.street_address, new.suburb, new.city, new.latitude, new.longitude)
    on conflict (business_id, label) do update
      set street_address = excluded.street_address, suburb = excluded.suburb, city = excluded.city,
          latitude = excluded.latitude, longitude = excluded.longitude;
  end if;

  return new;
end;
$$;

revoke all on function public.record_customer_business_job_details() from public, anon, authenticated;
drop trigger if exists record_customer_business_job_details on public.jobs;
create trigger record_customer_business_job_details after insert on public.jobs
for each row execute function public.record_customer_business_job_details();

notify pgrst, 'reload schema';

commit;
