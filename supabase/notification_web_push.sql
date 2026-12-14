-- Run after shared_notifications_foundation.sql.
-- Configure Vault secrets web_push_delivery_url and web_push_delivery_token
-- to enable dispatch. Missing configuration leaves the in-app inbox active.
begin;

create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null
);

create index if not exists push_subscriptions_recipient_idx on public.push_subscriptions (recipient_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

create or replace function public.dispatch_notification_web_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  delivery_url text;
  delivery_token text;
begin
  if not exists (select 1 from public.push_subscriptions where recipient_id = new.recipient_id) then
    return new;
  end if;

  select decrypted_secret into delivery_url
  from vault.decrypted_secrets where name = 'web_push_delivery_url';
  select decrypted_secret into delivery_token
  from vault.decrypted_secrets where name = 'web_push_delivery_token';

  if delivery_url is not null and delivery_token is not null then
    perform net.http_post(
      url := delivery_url,
      body := jsonb_build_object('id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || delivery_token),
      timeout_milliseconds := 60000
    );
  end if;
  return new;
exception when others then
  raise warning 'Web push dispatch unavailable for notification % (%)', new.id, sqlstate;
  return new;
end;
$$;

revoke all on function public.dispatch_notification_web_push() from public, anon, authenticated;

drop trigger if exists notification_web_push on public.notifications;
create trigger notification_web_push after insert on public.notifications
for each row execute function public.dispatch_notification_web_push();

commit;
