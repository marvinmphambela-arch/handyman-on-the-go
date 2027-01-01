import { createAdminClient } from "@/lib/supabase/admin";
import { parseWebsiteVisit } from "@/lib/website-analytics";

const responseHeaders = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      !request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 400, headers: responseHeaders });
  }
  const maxLength = 2048;
  if (Number(request.headers.get("content-length")) > maxLength) {
    return new Response(null, { status: 413, headers: responseHeaders });
  }

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > maxLength) return new Response(null, { status: 413, headers: responseHeaders });
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400, headers: responseHeaders });
  }
  const visit = parseWebsiteVisit(body);
  if (!visit) return new Response(null, { status: 400, headers: responseHeaders });

  try {
    const { error } = await createAdminClient().from("website_visits").upsert({
      id: visit.id,
      landing_page: visit.landingPage,
      source: visit.source,
      medium: visit.medium,
      campaign: visit.campaign,
      content: visit.content,
    }, { onConflict: "id", ignoreDuplicates: true });
    return new Response(null, { status: error ? 503 : 204, headers: responseHeaders });
  } catch {
    return new Response(null, { status: 503, headers: responseHeaders });
  }
}
