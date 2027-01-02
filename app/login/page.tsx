import SignedInAccount from "./signed-in-account";
import { createClient } from "@/lib/supabase/server";
import AuthForm from "./auth-form";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ role?: string; supportCase?: string; deleteAccount?: string }>;
}) {
  const { role, supportCase, deleteAccount } = await searchParams;
  const requestedRole = role === "customer" || role === "handyman" ? role : undefined;

  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      let destination = "/account";
      if (deleteAccount === "1") {
        destination = "/delete-account";
      } else if (typeof supportCase === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(supportCase)) {
        destination = `/support?case=${supportCase}`;
      } else if (requestedRole) {
        const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
        if (profile?.role === requestedRole) {
          destination = requestedRole === "customer" ? "/request" : "/handyman/verification";
        }
      }
      return <SignedInAccount email={user.email} destination={destination} />;
    }
  }

  return <AuthForm mode="login" requestedRole={requestedRole} returnForDeletion={deleteAccount === "1"} />;
}
