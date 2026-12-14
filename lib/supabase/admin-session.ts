import { redirect } from "next/navigation";
import { createClient } from "./server";

export function adminSessionUrl(path: "/login" | "/admin/mfa", supportCase?: string) {
  return supportCase ? `${path}?supportCase=${encodeURIComponent(supportCase)}` : path;
}

export async function requireAdminSession(supabase: Awaited<ReturnType<typeof createClient>>, supportCase?: string) {
  const { data, error } = await supabase.rpc("hgo_admin_session_status");
  if (error) throw new Error("Admin session security is unavailable.");
  if (data === "active") return;
  if (data === "not_admin") redirect("/account");
  redirect(adminSessionUrl(data === "mfa_required" ? "/admin/mfa" : "/login", supportCase));
}
