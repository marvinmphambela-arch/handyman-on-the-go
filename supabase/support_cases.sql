begin;

create table if not exists public.support_cases (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id),
  category text not null check (category in ('booking', 'payment', 'payout', 'account', 'other')),
  subject text not null check (char_length(btrim(subject)) between 3 and 120),
  status text not null default 'open' check (status in ('open', 'awaiting_customer', 'resolved')),
  job_id uuid references public.jobs(id),
  payout_id uuid references public.handyman_payout_requests(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (job_id is null or payout_id is null)
);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.support_cases(id),
  from_support boolean not null,
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);

create index if not exists support_cases_requester_recent on public.support_cases (requester_id, updated_at desc);
create index if not exists support_cases_status_recent on public.support_cases (status, updated_at desc);
create index if not exists support_messages_case_order on public.support_messages (case_id, created_at, id);

alter table public.support_cases enable row level security;
alter table public.support_messages enable row level security;

revoke all on public.support_cases, public.support_messages from public, anon, authenticated;
grant select on public.support_cases, public.support_messages to authenticated;

drop policy if exists "Requesters and admins can read support cases" on public.support_cases;
create policy "Requesters and admins can read support cases" on public.support_cases
  for select to authenticated using (requester_id = auth.uid() or public.is_hgo_admin());

drop policy if exists "Requesters and admins can read support messages" on public.support_messages;
create policy "Requesters and admins can read support messages" on public.support_messages
  for select to authenticated using (
    exists (select 1 from public.support_cases c where c.id = case_id)
  );

create or replace function public.create_support_case(
  p_category text, p_subject text, p_body text, p_job_id uuid default null, p_payout_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_case uuid;
begin
  if v_user is null or not exists (
    select 1 from public.profiles p where p.id = v_user and p.role in ('customer', 'handyman')
  ) then
    raise exception 'Sign in as a customer or handyman to contact support.' using errcode = '42501';
  end if;

  if p_category is null or p_category not in ('booking', 'payment', 'payout', 'account', 'other')
     or coalesce(char_length(btrim(p_subject)), 0) not between 3 and 120
     or coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Choose a category and enter a subject and message.';
  end if;

  if p_job_id is not null and not exists (
    select 1 from public.jobs j
    where j.id = p_job_id and (j.customer_id = v_user or public.handyman_has_accepted_booking(j.id))
  ) then
    raise exception 'This booking is unavailable for your account.' using errcode = '42501';
  end if;

  if p_payout_id is not null and not exists (
    select 1 from public.handyman_payout_requests r where r.id = p_payout_id and r.handyman_id = v_user
  ) then
    raise exception 'This payout is unavailable for your account.' using errcode = '42501';
  end if;

  if p_job_id is not null and p_payout_id is not null then
    raise exception 'Link one booking or one payout to each case.';
  end if;

  insert into public.support_cases (requester_id, category, subject, job_id, payout_id)
    values (v_user, p_category, btrim(p_subject), p_job_id, p_payout_id)
    returning id into v_case;

  insert into public.support_messages (case_id, from_support, body)
    values (v_case, false, btrim(p_body));

  return v_case;
end;
$$;

create or replace function public.reply_to_support_case(p_case_id uuid, p_body text, p_resolve boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_admin boolean := public.is_hgo_admin() is true;
  v_next_status text;
begin
  if v_user is null or (p_resolve is true and not v_admin) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;

  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Enter a message of up to 3,000 characters.';
  end if;

  -- The case update serialises replies and status changes.
  v_next_status := case when p_resolve is true then 'resolved'
                        when v_admin then 'awaiting_customer' else 'open' end;
  update public.support_cases
    set status = v_next_status, updated_at = now()
    where id = p_case_id and (requester_id = v_user or v_admin);
  if not found then
    raise exception 'This case is unavailable for your account.' using errcode = '42501';
  end if;

  insert into public.support_messages (case_id, from_support, body)
    values (p_case_id, v_admin, btrim(p_body));
end;
$$;

revoke all on function public.create_support_case(text, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reply_to_support_case(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.create_support_case(text, text, text, uuid, uuid) to authenticated;
grant execute on function public.reply_to_support_case(uuid, text, boolean) to authenticated;

create or replace function public.get_support_case_context(p_case_id uuid)
returns table (job_title text, payout_reference text)
language sql stable security definer set search_path = ''
as $$
  select j.title, r.transfer_reference
  from public.support_cases c
  left join public.jobs j on j.id = c.job_id
  left join public.handyman_payout_requests r on r.id = c.payout_id
  where c.id = p_case_id and (c.requester_id = auth.uid() or public.is_hgo_admin());
$$;

revoke all on function public.get_support_case_context(uuid) from public, anon, authenticated;
grant execute on function public.get_support_case_context(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
