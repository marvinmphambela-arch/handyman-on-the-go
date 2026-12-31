import { marketingFlyerBucket, marketingFlyerFormat, marketingUuid } from "@/lib/marketing";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const unavailable = () => new Response("Flyer unavailable.", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!marketingUuid.test(campaignId)) return unavailable();

  const supabase = await createClient();
  const { data: path } = await supabase.rpc("get_published_handyman_flyer", { p_campaign_id: campaignId });
  if (typeof path !== "string" || !path) return unavailable();

  const { data: file } = await createAdminClient().storage.from(marketingFlyerBucket).download(path);
  const format = file && await marketingFlyerFormat(file);
  if (!file || !format) return unavailable();

  return new Response(file, { headers: {
    "Content-Type": format.contentType,
    "Content-Disposition": `inline; filename="hgo-flyer.${format.extension}"`,
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=3600"
  } });
}
