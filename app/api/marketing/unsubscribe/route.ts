import { marketingUuid } from "@/lib/marketing";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token");
  if (!token || !marketingUuid.test(token)) {
    return new Response("Open the unsubscribe link from your HGO email.", { status: 400, headers });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("unsubscribe_handyman_marketing", { p_token: token });
  if (error) return new Response("We couldn’t unsubscribe you right now. Try again shortly.", { status: 503, headers });
  if (searchParams.get("return") !== "1") return new Response(null, { status: 204, headers });

  return new Response(null, { status: 303, headers: { ...headers, Location: "/marketing/unsubscribe?done=1" } });
}
