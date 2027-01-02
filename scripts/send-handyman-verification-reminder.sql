-- Run once in the HGO SQL Editor after the verification notification link is live.
-- The event key prevents duplicate reminders if this query is retried.
with eligible as (
  select id, coalesce(verification_status, 'pending') as verification_status
  from public.profiles
  where role = 'handyman'
    and account_status = 'active'
    and coalesce(verification_status, 'pending') in ('pending', 'under_review', 'rejected')
), created as (
  insert into public.notifications (
    recipient_id, recipient_role, notification_type, title, message, event_key
  )
  select id, 'handyman', 'handyman_identity_verification_reminder',
    case verification_status
      when 'under_review' then 'Check your identity verification'
      when 'rejected' then 'View your identity verification decision'
      else 'Complete your identity verification'
    end,
    case verification_status
      when 'under_review' then 'Your identity verification is with HGO for review. Open Identity Verification to check your status.'
      when 'rejected' then 'Open Identity Verification to view your decision and find out how to request a review from HGO Support.'
      else 'Add a clear photo of your ID or passport and a selfie. Once HGO approves your identity, you can receive matching job requests and send offers.'
    end,
    'handyman_identity_verification_reminder:initial:' || id::text
  from eligible
  on conflict (event_key) where event_key is not null do nothing
  returning recipient_id
)
select
  (select count(*) from eligible) as eligible_handymen,
  count(*) as notifications_created,
  count(*) filter (where exists (
    select 1 from public.push_subscriptions s where s.recipient_id = created.recipient_id
  )) as recipients_with_push_enabled
from created;
