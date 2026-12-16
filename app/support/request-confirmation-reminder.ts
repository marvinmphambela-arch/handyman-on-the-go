"use server";

import { createClient } from "@/lib/supabase/server";

export async function requestConfirmationReminder(caseId: string) {
  const supabase = await createClient();
  const { data: email, error } = await supabase.rpc("coordinator_request_confirmation_reminder", {
    p_case_id: caseId,
  });
  if (error || typeof email !== "string") {
    return "A reminder is unavailable for this case right now.";
  }

  const { error: resendError } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: "https://handymanonthego.co.za/auth/callback" },
  });
  if (resendError?.status === 429) return "Please wait before requesting another confirmation email.";
  if (resendError) return "Could not request a confirmation email. Please try again.";
  return "Confirmation reminder requested.";
}
