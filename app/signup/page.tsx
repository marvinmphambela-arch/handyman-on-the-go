import AuthForm from "../login/auth-form";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: {
  searchParams: Promise<{ role?: string; ref?: string | string[] }>;
}) {
  const { role, ref } = await searchParams;
  const requestedRole = role === "customer" || role === "handyman" ? role : undefined;
  const referralCode = requestedRole === "handyman" && typeof ref === "string"
    && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ref) ? ref : undefined;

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

  return <AuthForm
    mode="signup"
    requestedRole={requestedRole}
    launchCreditOpen={launchCreditOpen}
    referralCode={referralCode}
  />;
}
