import AuthForm from "../login/auth-form";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const { role } = await searchParams;
  const requestedRole = role === "customer" || role === "handyman" ? role : undefined;

  let launchCreditOpen = false;
  if (requestedRole !== "customer") {
    try {
      const supabase = await createClient();
      const { data } = await supabase.rpc("handyman_launch_credit_is_open")
        .abortSignal(AbortSignal.timeout(2500));
      launchCreditOpen = data === true;
    } catch {
      // The signup form can render while promotion status is unavailable.
    }
  }

  return <AuthForm mode="signup" requestedRole={requestedRole} launchCreditOpen={launchCreditOpen} />;
}
