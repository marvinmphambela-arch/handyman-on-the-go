"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function sendConfirmationReminder(accountId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in as an administrator to send a reminder." };

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") {
    return { error: "Only an administrator can send a confirmation reminder." };
  }

  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(accountId)) {
    return { error: "Choose a valid handyman account." };
  }

  try {
    const admin = createAdminClient();
    const { data: account, error: profileError } = await admin.from("profiles")
      .select("role, account_status").eq("id", accountId).maybeSingle();

    if (profileError) return { error: "Could not check this handyman account. Please try again." };
    if (account?.role !== "handyman" || account.account_status !== "active") {
      return { error: "Reminders are available for active handyman accounts." };
    }

    const { data, error: lookupError } = await admin.auth.admin.getUserById(accountId);
    if (lookupError || !data.user?.email) {
      return { error: "Could not find an email address for this handyman." };
    }
    if (data.user.email_confirmed_at) {
      return { error: "This handyman has already confirmed their email." };
    }

    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: data.user.email,
      options: { emailRedirectTo: "https://handymanonthego.co.za/auth/callback" },
    });
    if (resendError?.status === 429) {
      return { error: "Please wait a few minutes before sending another reminder." };
    }
    if (resendError) return { error: "Could not send the confirmation reminder. Please try again." };

    return { success: true };
  } catch {
    return { error: "Could not send the confirmation reminder. Please try again." };
  }
}
