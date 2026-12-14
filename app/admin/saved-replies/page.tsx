import { requireAdminSession } from "@/lib/supabase/admin-session";
import AdminSessionActivity from "@/components/admin-session-activity";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SavedReplies from "./saved-replies";

export default async function AdminSavedReplies() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/account");
  await requireAdminSession(supabase);

  return <main className="request-page"><AdminSessionActivity />
    <div className="container request-shell">
      <nav className="button-row" aria-label="Admin navigation">
        <Link href="/admin" className="btn btn-outline-dark">Back to admin</Link>
        <Link href="/support" className="btn btn-outline-dark">Support queue</Link>
      </nav>
      <div className="request-heading">
        <h1>Saved replies</h1>
        <p>Find an answer, copy it, then personalise it before sending.</p>
      </div>
      <SavedReplies />
    </div>
  </main>;
}
