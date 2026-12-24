import AuthForm from "../login/auth-form";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  let launchCreditOpen = false;
  try {
    const supabase = await createClient();
    const { data } = await supabase.rpc("handyman_launch_credit_is_open");
    launchCreditOpen = data === true;
  } catch {
    // The signup form can render while promotion status is unavailable.
  }

  return <AuthForm mode="signup" launchCreditOpen={launchCreditOpen} />;
}
