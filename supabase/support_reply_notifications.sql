-- Run after support_cases.sql and shared_notification_events.sql.
begin;

create or replace function public.notify_requester_of_support_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (
    recipient_id, recipient_role, notification_type, title, message, metadata, event_key
  )
  select
    c.requester_id, p.role::text, 'support_reply',
    'HGO Support replied to your case',
    'Open your support case to read the reply.',
    jsonb_build_object('support_case_id', c.id),
    'support_reply:' || new.id::text
  from public.support_cases c
  join public.profiles p on p.id = c.requester_id
  where c.id = new.case_id
    and p.role in ('customer', 'handyman')
  on conflict (event_key) where event_key is not null do nothing;

  return new;
end;
$$;

revoke all on function public.notify_requester_of_support_reply() from public, anon, authenticated;

drop trigger if exists notify_requester_of_support_reply on public.support_messages;
create trigger notify_requester_of_support_reply
after insert on public.support_messages
for each row when (new.from_support)
execute function public.notify_requester_of_support_reply();

commit;
