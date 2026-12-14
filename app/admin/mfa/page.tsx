import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { adminSessionUrl } from "@/lib/supabase/admin-session";
import AdminMfaForm from "./form";

export default async function AdminMfaPage({ searchParams }: {
  searchParams: Promise<{ supportCase?: string }>;
}) {
  const requested = (await searchParams).supportCase;
  const supportCase = typeof requested === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requested)
    ? requested : undefined;
  const destination = supportCase ? `/support?case=${supportCase}` : "/admin";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(adminSessionUrl("/login", supportCase));
  const { data, error } = await supabase.rpc("hgo_admin_session_status");
  if (error) throw new Error("Admin session security is unavailable.");
  if (data === "not_admin") redirect("/account");
  if (data === "active") redirect(destination);
  if (data !== "mfa_required") redirect(adminSessionUrl("/login", supportCase));
  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) throw new Error("Unable to load authenticator factors.");
  return <main className="request-page"><div className="container request-shell">
    <AdminMfaForm factors={factors.data.totp.map(({ id, friendly_name }) => ({ id, name: friendly_name }))} destination={destination} />
  </div></main>;
}
