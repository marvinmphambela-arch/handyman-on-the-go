import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    const host = url.hostname;
    return url.protocol === "https:" && !url.port && !url.username && !url.password && !url.hash
      && (host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com"
        || host === "web.push.apple.com" || host.endsWith(".push.apple.com")
        || host.endsWith(".notify.windows.com"));
  } catch {
    return false;
  }
}

export async function GET() {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY;
  return Response.json({ publicKey: process.env.WEB_PUSH_PRIVATE_KEY && process.env.WEB_PUSH_DELIVERY_TOKEN && process.env.WEB_PUSH_SUBJECT ? publicKey ?? null : null });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Sign in to enable notifications." }, { status: 401 });

  const entry = await request.json().catch(() => null);
  if (!validEndpoint(entry?.endpoint)) {
    return Response.json({ error: "Unsupported browser push endpoint." }, { status: 400 });
  }

  const admin = createAdminClient();
  if (entry.check === true) {
    const { data, error } = await admin.from("push_subscriptions").select("endpoint")
      .eq("endpoint", entry.endpoint).eq("recipient_id", user.id).maybeSingle();
    return new Response(null, { status: error ? 503 : data ? 204 : 404 });
  }

  if (entry.unsubscribe === true) {
    const { error } = await admin.from("push_subscriptions").delete()
      .eq("endpoint", entry.endpoint).eq("recipient_id", user.id);
    return new Response(null, { status: error ? 503 : 204 });
  }

  const { p256dh, auth } = entry.keys ?? {};
  if (typeof p256dh !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(p256dh)
      || typeof auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(auth)) {
    return Response.json({ error: "Invalid push subscription." }, { status: 400 });
  }

  const { error } = await admin.from("push_subscriptions").upsert({
    endpoint: entry.endpoint, recipient_id: user.id, p256dh, auth
  }, { onConflict: "endpoint" });
  return new Response(null, { status: error ? 503 : 204 });
}
