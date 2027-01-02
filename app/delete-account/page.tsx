import Link from "next/link";
import { supportEmail, supportEmailHref } from "@/lib/support-contacts";
import { createClient } from "@/lib/supabase/server";
import DeleteAccountForm from "./delete-account-form";

export const metadata = { title: "Delete your HGO account | Handyman on the Go" };

export default async function DeleteAccountPage() {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? await createClient() : null;
  const { data: { user } } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
  const { data: openRequest } = supabase && user
    ? await supabase.from("support_cases").select("id").eq("requester_id", user.id)
      .eq("category", "account_deletion").neq("status", "resolved").maybeSingle()
    : { data: null };

  return <main className="request-page">
    <header className="request-nav">
      <div className="container request-nav-inner">
        <Link href={user ? "/account" : "/"} className="back-link">
          {user ? "Back to my account" : "Handyman on the Go home"}
        </Link>
      </div>
    </header>
    <div className="container request-shell">
      <div className="request-heading">
        <h1>Delete your HGO account</h1>
        <p>Customers and handymen can request deletion of their account and associated personal data.</p>
      </div>
      <section className="request-card">
        <h2>Request deletion</h2>
        <p>We’ll confirm when deletion is complete. HGO Support will contact you if you have an open booking, payout, or balance that needs to be settled first.</p>
        <p>We may retain records needed for legal obligations, accounting, or disputes. See the <Link href="/policies#privacy">HGO privacy policy</Link> for details.</p>
        {openRequest ? <>
          <p role="status">Your deletion request is with HGO Support.</p>
          <Link href={`/support?case=${openRequest.id}`} className="btn btn-outline-dark">View deletion request</Link>
        </> : user ? <DeleteAccountForm /> : <Link href="/login?deleteAccount=1" className="btn btn-orange">Sign in to request deletion</Link>}
      </section>
      <section className="request-card">
        <h2>Can’t sign in?</h2>
        <p>Email <a href={`${supportEmailHref}?subject=HGO%20account%20deletion`}>{supportEmail}</a> with your deletion request and the email address on your HGO account. We’ll help you verify ownership.</p>
        <Link href="/forgot-password" className="btn btn-outline-dark">Reset password</Link>
      </section>
    </div>
  </main>;
}
