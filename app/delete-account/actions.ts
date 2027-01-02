"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function requestAccountDeletion(_previous: string, formData: FormData) {
  if (formData.get("confirm") !== "on") return "Confirm that you want to delete your HGO account.";

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?deleteAccount=1");

  const { data: caseId, error } = await supabase.rpc("request_account_deletion");
  if (error || typeof caseId !== "string") {
    return "We couldn’t submit your request. Try again or email HGO Support from the address on your account.";
  }

  redirect(`/support?case=${encodeURIComponent(caseId)}`);
}
