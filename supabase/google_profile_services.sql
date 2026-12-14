-- Apply before deploying the forms that expose these catalogue entries.
begin;

insert into public.service_categories (name, description, active)
values
  ('Drywall & Partitioning', 'Drywall installation and repairs, including interior partitions', true),
  ('Flooring Installation & Repair', 'Install or repair flooring', true),
  ('TV Mounting', 'Mount televisions and brackets on walls', true),
  ('Moving Assistance', 'Help with lifting, loading and moving household items', true)
on conflict (name) do nothing;

commit;
