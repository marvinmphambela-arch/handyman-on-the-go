import { createClient } from "@/lib/supabase/server";
import { supportScreenshotBucket, supportScreenshotFormat } from "@/lib/support-screenshot";

export async function GET(_request: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const unavailable = () => new Response("Screenshot unavailable.", { status: 404, headers });
  const { messageId } = await params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(messageId)) return unavailable();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return unavailable();

  const { data: message } = await supabase.from("support_messages").select("screenshot_path").eq("id", messageId).maybeSingle();
  if (!message?.screenshot_path) return unavailable();

  const { data: file } = await supabase.storage.from(supportScreenshotBucket).download(message.screenshot_path, {}, { cache: "no-store" });
  const format = file && await supportScreenshotFormat(file);
  if (!file || !format) return unavailable();

  return new Response(file, {
    headers: {
      ...headers,
      "Content-Type": format.contentType,
      "Content-Disposition": `inline; filename="hgo-support-screenshot.${format.extension}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
