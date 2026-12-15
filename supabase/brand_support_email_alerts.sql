-- Apply after support_email_alerts.sql to update the existing scheduled sender.
begin;

create or replace function public.deliver_support_email_alerts()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  api_key text;
  item record;
  case_url text;
begin
  if not pg_try_advisory_xact_lock(325707146) then
    return;
  end if;

  update public.support_email_outbox q
  set delivered_at = now()
  from net._http_response r
  where q.request_id = r.id and q.delivered_at is null and q.stopped_at is null
    and r.status_code between 200 and 299;

  update public.support_email_outbox
  set stopped_at = now()
  where delivered_at is null and stopped_at is null and next_attempt_at <= now()
    and (attempts >= 7 or created_at <= now() - interval '23 hours');

  select decrypted_secret into api_key
  from vault.decrypted_secrets where name = 'support_alert_resend_api_key';
  if nullif(btrim(api_key), '') is null then
    return;
  end if;

  for item in
    select q.message_id, q.attempts, m.case_id
    from public.support_email_outbox q
    join public.support_messages m on m.id = q.message_id
    where q.delivered_at is null and q.stopped_at is null and q.next_attempt_at <= now()
    order by q.next_attempt_at, q.message_id
    limit 30
  loop
    case_url := 'https://handymanonthego.co.za/support?case=' || item.case_id::text;
    update public.support_email_outbox
    set request_id = net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || api_key,
        'Idempotency-Key', 'hgo-support-message/' || item.message_id::text
      ),
      body := jsonb_build_object(
        'from', 'HGO Support Alerts <accounts@handymanonthego.co.za>',
        'to', jsonb_build_array('support@handymanonthego.co.za'),
        'subject', 'New message in the HGO support queue',
        'text', 'Sign in to HGO to read and respond to the support case:' || chr(10) || case_url,
        'html', format($email$
<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#f7f0e5;font-family:Arial,sans-serif;color:#08263b">
  <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;margin:0 auto;background:#fff">
    <tr><td align="center" bgcolor="#08263b" style="padding:28px 24px;color:#fff">
      <img src="https://handymanonthego.co.za/hgo-home-192.png" width="64" height="64" alt="HGO logo" style="display:block;margin:0 auto 12px;border:0">
      <strong style="font-size:22px">Handyman on the Go</strong>
    </td></tr>
    <tr><td style="padding:28px 24px">
      <h1 style="margin:0 0 16px;font-size:26px;line-height:1.25">New message in the HGO support queue</h1>
      <p style="margin:0 0 22px;font-size:16px;line-height:1.5">Sign in to HGO to read and respond to the support case.</p>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0">
        <tr><td bgcolor="#ff901f" style="border-radius:8px">
          <a href="%1$s" style="display:inline-block;padding:14px 22px;color:#08263b;font-size:16px;font-weight:bold;text-decoration:none">View support case</a>
        </td></tr>
      </table>
      <p style="margin:22px 0 0;font-size:14px;line-height:1.5">If the button doesn’t work, <a href="%1$s" style="color:#154d70;text-decoration:underline">open the support case</a>.</p>
    </td></tr>
  </table>
</body>
</html>
$email$, case_url)
      ),
      timeout_milliseconds := 15000
    ),
    attempts = item.attempts + 1,
    next_attempt_at = now() + make_interval(mins => (2 ^ item.attempts)::int)
    where message_id = item.message_id;
  end loop;
end;
$$;

revoke all on function public.deliver_support_email_alerts() from public, anon, authenticated;

commit;
