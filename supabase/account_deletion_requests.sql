-- Apply after support_cases.sql and booking_safety_review.sql.
begin;

alter table public.support_cases drop constraint if exists support_cases_category_check;
alter table public.support_cases add constraint support_cases_category_check
  check (category in ('booking', 'payment', 'payout', 'account', 'other', 'safety', 'account_deletion'));

create unique index if not exists support_cases_account_deletion_idx on public.support_cases (requester_id)
  where category = 'account_deletion';

create or replace function public.request_account_deletion()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  requester uuid := auth.uid();
  request_id uuid;
begin
  if requester is null or not exists (
    select 1 from public.profiles where id = requester and role in ('customer', 'handyman')
  ) then
    raise exception 'Sign in as a customer or handyman to request deletion.' using errcode = '42501';
  end if;

  insert into public.support_cases as existing (requester_id, category, subject)
  values (requester, 'account_deletion', 'Account deletion request')
  on conflict (requester_id) where category = 'account_deletion'
  do update set status = 'open', updated_at = now()
  where existing.status = 'resolved'
  returning id into request_id;

  if found then
    insert into public.support_messages (case_id, from_support, body)
    values (request_id, false, 'I request deletion of my HGO account and its associated personal data.');
  else
    select id into request_id from public.support_cases
    where requester_id = requester and category = 'account_deletion';
  end if;

  return request_id;
end;
$$;

revoke all on function public.request_account_deletion() from public, anon, authenticated;
grant execute on function public.request_account_deletion() to authenticated;

notify pgrst, 'reload schema';
commit;
