import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const previewOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter(Boolean)
    .map(host => `https://${host}`);
  const isPreviewOrigin = process.env.VERCEL_ENV === "preview" && previewOrigins.includes(origin);
  const appUrl = process.env.NODE_ENV === "production" && !isPreviewOrigin
    ? "https://handymanonthego.co.za"
    : origin;
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const requestedPath = searchParams.get("next");
      const safePath = requestedPath?.startsWith("/") && !requestedPath.startsWith("//") ? requestedPath : "/account";
      const destination = new URL(safePath, appUrl);
      return NextResponse.redirect(destination.origin === appUrl ? destination : new URL("/account", appUrl));
    }
  }

  return NextResponse.redirect(new URL("/login?message=confirmation", appUrl));
}
