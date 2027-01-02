import { createECDH, createHash, timingSafeEqual } from "node:crypto";
import { sendNotification } from "web-push";
import { supportCaseLink } from "@/lib/support-case-link";
import { bookingChatNotificationLink } from "@/lib/booking-chat";
import { handymanVerificationReminder } from "@/lib/handyman-verification-notification";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

// Lock-screen previews describe the event without exposing job titles,
// addresses, offer amounts or customer-entered messages.
const previews = new Map<string, { title: string; body: string }>([
  ["booking_under_review", { title: "Booking under review", body: "Open HGO for the latest booking update." }],
  ["admin_profile_signup", { title: "New HGO signup", body: "Open Account Management to review the new profile." }],
  ["admin_support_message", { title: "New message for HGO Support", body: "Open the support case to read and respond." }],
  ["support_reply", { title: "HGO Support replied to your case", body: "Open your support case to read the reply." }],
  ["booking_chat_message", { title: "New booking message", body: "Open the booking chat to read your message." }],
  [handymanVerificationReminder.type, { title: "Identity verification update", body: "Open HGO to check your verification status." }],
  ["new_matching_job", { title: "New job near you", body: "A job matching your services is open. View the request to make an offer." }],
  ["handyman_offer_received", { title: "Handyman offer received", body: "You have an offer to review. Open the request for the price and arrival estimate." }],
  ["offer_accepted", { title: "Your offer was accepted", body: "The customer confirmed your booking. Open the app for the job details." }],
  ["offer_not_selected", { title: "Offer not selected", body: "The customer didn’t select your offer. Open the app to view the update." }],
  ["handyman_en_route", { title: "Your handyman is on the way", body: "Open your booking to see the latest update." }],
  ["handyman_arrival_requested", { title: "Your handyman reported arriving", body: "Confirm their arrival in the app when you’re together." }],
  ["customer_confirmed_start", { title: "The customer confirmed your arrival", body: "The job is now in progress." }],
  ["work_started", { title: "Work has started", body: "Your booking is now in progress." }],
  ["job_completed", { title: "Job completed", body: "The customer confirmed the job is complete." }],
  ["booking_cancelled", { title: "Booking cancelled", body: "This booking has been cancelled. Open the app for details." }],
]);

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export async function POST(request: Request) {
  const token = process.env.WEB_PUSH_DELIVERY_TOKEN;
  if (!token || !timingSafeEqual(digest(`Bearer ${token}`), digest(request.headers.get("authorization") ?? ""))) {
    return new Response(null, { status: 401 });
  }

  const { WEB_PUSH_PUBLIC_KEY: publicKey, WEB_PUSH_PRIVATE_KEY: privateKey, WEB_PUSH_SUBJECT: subject } = process.env;
  if (!publicKey || !privateKey || !subject) return new Response(null, { status: 503 });

  try {
    const key = createECDH("prime256v1");
    key.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (key.getPublicKey().toString("base64url") !== publicKey) throw new Error();
  } catch {
    console.warn("Push delivery configuration has invalid or mismatched VAPID keys.");
    return Response.json({ error: "invalid_vapid_key_pair" }, { status: 503 });
  }

  try {
    const url = new URL(subject);
    if (url.protocol !== "mailto:" && url.protocol !== "https:") throw new Error();
    if (subject !== subject.trim()) throw new Error();
  } catch {
    return Response.json({ error: "invalid_vapid_subject" }, { status: 503 });
  }

  const input = await request.json().catch(() => null);
  const id = input?.id;
  if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
    return new Response(null, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: notification, error } = await admin.from("notifications")
    .select("id,recipient_id,recipient_role,read_at,notification_type,metadata").eq("id", id).maybeSingle();
  if (error) return new Response(null, { status: 503 });
  if (!notification || notification.read_at) return new Response(null, { status: 204 });

  const { data: subscriptions, error: subscriptionError } = await admin.from("push_subscriptions")
    .select("endpoint,p256dh,auth").eq("recipient_id", notification.recipient_id);
  if (subscriptionError) return new Response(null, { status: 503 });

  const caseHref = ["support_reply", "admin_support_message"].includes(notification.notification_type) ? supportCaseLink(notification.metadata) : null;
  const chatHref = notification.notification_type === "booking_chat_message" ? bookingChatNotificationLink(notification.metadata) : null;
  const isVerificationReminder = notification.recipient_role === "handyman" && notification.notification_type === handymanVerificationReminder.type;
  const payload = JSON.stringify({
    id,
    ...previews.get(notification.notification_type),
    href: isVerificationReminder ? handymanVerificationReminder.href : chatHref ?? caseHref ?? (notification.recipient_role === "admin"
      ? notification.notification_type === "admin_support_message" ? "/support" : "/admin#accounts"
      : notification.recipient_role === "handyman" ? "/handyman" : "/account")
  });

  const results = await Promise.allSettled(subscriptions.map(async ({ endpoint, p256dh, auth }) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, payload, {
        vapidDetails: { subject, publicKey, privateKey }, TTL: 3600, timeout: 5000
      });
    } catch (failure) {
      const status = (failure as { statusCode?: number }).statusCode;
      if (status !== 404 && status !== 410) {
        const providerError = failure as { body?: unknown; code?: unknown; message?: unknown };
        let reason: string | undefined;
        if (typeof providerError.body === "string") {
          try {
            const code = JSON.parse(providerError.body)?.reason;
            const known = ["BadJwtToken", "BadVapidToken", "VapidPkHashMismatch", "BadWebPushRequest", "BadPayload", "Forbidden", "TooManyRequests"];
            if (typeof code === "string" && known.includes(code)) reason = code;
          } catch {
            // Provider bodies can contain subscription details, so never log them.
          }
        }
        const transportCodes = ["ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID"];
        if (!reason && typeof providerError.code === "string" && transportCodes.includes(providerError.code)) {
          reason = providerError.code;
        } else if (!reason && providerError.message === "Socket timeout") {
          reason = "SocketTimeout";
        } else if (!reason && typeof status !== "number") {
          reason = "LocalPushError";
        }
        const detail = { status: typeof status === "number" ? status : null, reason };
        console.warn("Push provider delivery failed.", { notificationId: id, ...detail });
        return detail;
      }
      await admin.from("push_subscriptions").delete().eq("endpoint", endpoint)
        .eq("recipient_id", notification.recipient_id).eq("p256dh", p256dh);
    }
  }));

  const failures = results.flatMap(result => result.status === "rejected" ? [{ status: null, reason: undefined }] : result.value ? [result.value] : []);
  if (failures.length) {
    console.warn("One or more browser push alerts could not be delivered.", { notificationId: id });
    return Response.json({ error: "push_delivery_failed", failures }, { status: 502 });
  }
  return new Response(null, { status: 204 });
}
