import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const previewOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter(Boolean)
    .map(host => `https://${host}`);
  const isVercelPreview = process.env.VERCEL_ENV === "preview" && previewOrigins.includes(origin);
  const isConfiguredPreview = origin === process.env.HGO_AUTH_PREVIEW_ORIGIN && origin.startsWith("https://");
  const isPreviewOrigin = isVercelPreview || isConfiguredPreview;
  const appUrl = process.env.NODE_ENV === "production" && !isPreviewOrigin
    ? "https://handymanonthego.co.za"
    : origin;
  const code = searchParams.get("code");
  const requestedPath = searchParams.get("next");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const safePath = requestedPath?.startsWith("/") && !requestedPath.startsWith("//") ? requestedPath : "/account";
      const destination = new URL(safePath, appUrl);
      return NextResponse.redirect(destination.origin === appUrl ? destination : new URL("/account", appUrl));
    }
  }

  const loginUrl = new URL("/login", appUrl);
  loginUrl.searchParams.set("message", "confirmation");
  if (requestedPath === "/request") loginUrl.searchParams.set("role", "customer");
  if (requestedPath === "/handyman/verification") loginUrl.searchParams.set("role", "handyman");
  return NextResponse.redirect(loginUrl);
}
