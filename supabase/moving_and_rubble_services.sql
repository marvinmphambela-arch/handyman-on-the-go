begin;

insert into public.service_categories (name, description, active)
values
  ('Rubble Removal', 'Garden waste and ordinary building debris collection and lawful disposal. Excludes hazardous materials.', true),
  ('Small House & Office Moves', 'Furniture pickups and small household or office moves by bakkie or truck.', true)
on conflict (name) do nothing;

commit;
