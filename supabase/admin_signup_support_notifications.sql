-- Apply after shared_notification_events.sql and support_cases.sql.
begin;

alter table public.notifications drop constraint if exists notifications_recipient_role_check;
alter table public.notifications add constraint notifications_recipient_role_check
  check (recipient_role in ('customer', 'handyman', 'admin'));

create or replace function public.notify_admins_of_hgo_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  alert_type text;
  alert_title text;
  alert_message text;
  alert_metadata jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'profiles' then
    alert_type := 'admin_profile_signup';
    alert_title := case new.role when 'handyman' then 'New handyman signup' else 'New customer signup' end;
    alert_message := 'Open Account Management to review the new profile.';
  else
    alert_type := 'admin_support_message';
    alert_title := 'New message for HGO Support';
    alert_message := 'Open the support case to read and respond.';
    alert_metadata := jsonb_build_object('support_case_id', new.case_id);
  end if;

  insert into public.notifications (
    recipient_id, recipient_role, notification_type, title, message, metadata, event_key
  )
  select
    p.id, 'admin', alert_type, alert_title, alert_message, alert_metadata,
    alert_type || ':' || new.id::text || ':' || p.id::text
  from public.profiles p
  where p.role = 'admin'
  on conflict (event_key) where event_key is not null do nothing;

  return new;
exception when others then
  raise warning 'Could not record admin activity alert for % (%).', tg_table_name, sqlstate;
  return new;
end;
$$;

revoke all on function public.notify_admins_of_hgo_activity() from public, anon, authenticated;

drop trigger if exists notify_admins_of_profile_signup on public.profiles;
create trigger notify_admins_of_profile_signup
after insert on public.profiles
for each row when (new.role in ('customer', 'handyman'))
execute function public.notify_admins_of_hgo_activity();

drop trigger if exists notify_admins_of_support_message on public.support_messages;
create trigger notify_admins_of_support_message
after insert on public.support_messages
for each row when (not new.from_support)
execute function public.notify_admins_of_hgo_activity();

commit;
