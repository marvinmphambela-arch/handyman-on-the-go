import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CampaignForm from "./campaign-form";
import styles from "../communications.module.css";

export const metadata = { title: "Marketing campaigns | HGO Admin" };

type CampaignRecord = {
  id: string;
  subject: string;
  queued_at: string;
  trade: string | null;
  area: string | null;
  accepted: number;
  pending: number;
  failed: number;
  skipped: number;
};

type CampaignDashboard = {
  emailReady: boolean;
  trades: string[];
  areas: string[];
  campaigns: CampaignRecord[];
};

export default async function MarketingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: isAdmin } = await supabase.rpc("is_hgo_admin");
  if (isAdmin !== true) redirect("/account");

  const { data, error } = await supabase.rpc("admin_handyman_marketing_dashboard");
  const dashboard = error ? null : data as CampaignDashboard;
  return <main className="request-page">
    <header className="request-nav"><div className="container request-nav-inner">
      <Link className="back-link" href="/admin">Back to Admin</Link>
    </div></header>
    <div className={`container request-shell ${styles.shell}`}>
      <h1>Marketing campaigns</h1>
      {dashboard ? <>
        <CampaignForm trades={dashboard.trades} areas={dashboard.areas} emailReady={dashboard.emailReady} />
        <section className="request-card">
          <h2>Recent campaigns</h2>
          {dashboard.campaigns.length ? <ul className={styles.campaigns}>{dashboard.campaigns.map(campaign =>
            <li key={campaign.id}>
              <div>
                <strong>{campaign.subject}</strong>
                <p className="form-hint">
                  <time dateTime={campaign.queued_at}>{new Date(campaign.queued_at).toLocaleString("en-ZA", {
                    timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short"
                  })}</time>
                  {" · "}{campaign.trade ?? "All trades"}{" · "}{campaign.area ?? "All service areas"}
                </p>
              </div>
              <div className={`form-hint ${styles.stats}`}>
                <span>{campaign.accepted} accepted by email provider</span>
                <span>{campaign.pending} pending</span>
                <span>{campaign.failed} failed</span>
                <span>{campaign.skipped} skipped</span>
              </div>
            </li>
          )}</ul> : <p className="form-hint">Campaigns will appear here after you send them.</p>}
        </section>
      </> : <section className="request-card"><p className="form-error" role="alert">Campaigns are unavailable. Check the communications setup and refresh.</p></section>}
    </div>
  </main>;
}
