import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AuthForm from "./auth-form";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ role?: string; supportCase?: string }>;
}) {
  const { role, supportCase } = await searchParams;
  const requestedRole = role === "customer" || role === "handyman" ? role : undefined;

  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      if (typeof supportCase === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(supportCase)) {
        redirect(`/support?case=${supportCase}`);
      }
      if (requestedRole) {
        const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
        if (profile?.role === requestedRole) {
          redirect(requestedRole === "customer" ? "/request" : "/handyman/verification");
        }
      }
      redirect("/account");
    }
  }

  return <AuthForm mode="login" requestedRole={requestedRole} />;
}
