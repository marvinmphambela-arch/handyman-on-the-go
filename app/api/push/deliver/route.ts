import { createHash, timingSafeEqual } from "node:crypto";
import { sendNotification } from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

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

  const input = await request.json().catch(() => null);
  const id = input?.id;
  if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
    return new Response(null, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: notification, error } = await admin.from("notifications")
    .select("id,recipient_id,recipient_role,read_at").eq("id", id).maybeSingle();
  if (error) return new Response(null, { status: 503 });
  if (!notification || notification.read_at) return new Response(null, { status: 204 });

  const { data: subscriptions, error: subscriptionError } = await admin.from("push_subscriptions")
    .select("endpoint,p256dh,auth").eq("recipient_id", notification.recipient_id);
  if (subscriptionError) return new Response(null, { status: 503 });

  const payload = JSON.stringify({
    id,
    href: notification.recipient_role === "handyman" ? "/handyman" : "/account"
  });

  const results = await Promise.allSettled(subscriptions.map(async ({ endpoint, p256dh, auth }) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, payload, {
        vapidDetails: { subject, publicKey, privateKey }, TTL: 3600, timeout: 5000
      });
    } catch (failure) {
      const status = (failure as { statusCode?: number }).statusCode;
      if (status !== 404 && status !== 410) throw failure;
      await admin.from("push_subscriptions").delete().eq("endpoint", endpoint)
        .eq("recipient_id", notification.recipient_id).eq("p256dh", p256dh);
    }
  }));

  if (results.some(result => result.status === "rejected")) {
    console.warn("One or more browser push alerts could not be delivered.", { notificationId: id });
    return new Response(null, { status: 502 });
  }
  return new Response(null, { status: 204 });
}
