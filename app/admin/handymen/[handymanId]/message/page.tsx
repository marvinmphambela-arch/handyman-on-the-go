import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import MessageHandymanForm from "./message-form";
import styles from "../../../communications.module.css";

export const metadata = { title: "Message handyman | HGO Admin" };

export default async function MessageHandymanPage({ params }: { params: Promise<{ handymanId: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: isAdmin } = await supabase.rpc("is_hgo_admin");
  if (isAdmin !== true) redirect("/account");

  const { handymanId } = await params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(handymanId)) notFound();
  const [{ data: handyman }, { data: recentCases }, { data: emailStatus }] = await Promise.all([
    createAdminClient().from("profiles").select("full_name").eq("id", handymanId).eq("role", "handyman").maybeSingle(),
    supabase.from("support_cases").select("id, subject, status").eq("requester_id", handymanId)
      .order("updated_at", { ascending: false }).limit(8),
    supabase.rpc("admin_handyman_account_email_status", { p_handyman_id: handymanId })
  ]);
  if (!handyman) notFound();

  return <main className="request-page">
    <header className="request-nav"><div className="container request-nav-inner">
      <Link className="back-link" href="/admin#accounts">Back to Account Management</Link>
      <Link className="back-link" href="/support">Support queue</Link>
    </div></header>
    <div className={`container request-shell ${styles.shell}`}>
      <h1>Message {handyman.full_name || "handyman"}</h1>
      <MessageHandymanForm handymanId={handymanId}
        emailStatus={emailStatus === "ready" || emailStatus === "unconfirmed" ? emailStatus : "unavailable"} />
      {recentCases?.length ? <section className="request-card">
        <h2>Recent conversations</h2>
        <ul className={styles.conversations}>{recentCases.map(item => <li key={item.id}>
          <Link href={`/support?case=${item.id}`}>{item.subject}</Link>
          <span>{item.status === "resolved" ? "Resolved" : item.status === "awaiting_customer" ? "Awaiting reply" : "Open"}</span>
        </li>)}</ul>
      </section> : null}
    </div>
  </main>;
}
