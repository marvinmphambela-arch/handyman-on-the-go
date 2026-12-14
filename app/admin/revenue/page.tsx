import { requireAdminSession } from "@/lib/supabase/admin-session";
import AdminSessionActivity from "@/components/admin-session-activity";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dateRange, labels, money, pageSize, reportTime, type RevenueReport } from "./report";
import styles from "./revenue.module.css";

type Query = { from?: string; through?: string; page?: string };

export default async function AdminRevenue({ searchParams }: { searchParams: Promise<Query> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/account");
  await requireAdminSession(supabase);

  const query = await searchParams;
  const { from, through } = dateRange(query.from, query.through);
  const requestedPage = Number(query.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1000000 ? requestedPage : 1;
  const offset = (page - 1) * pageSize;
  const period = new URLSearchParams({ from, through }).toString();
  const invalidRange = from > through;
  const result = invalidRange ? null : await supabase.rpc("admin_platform_revenue", {
    p_from: from, p_through: through, p_limit: pageSize, p_offset: offset
  });
  const report = result?.data as RevenueReport | null;
  const totals = report?.totals;

  return (
    <main className={`container ${styles.report}`}><AdminSessionActivity />
      <Link href="/admin" className="btn btn-outline-dark">Back to admin</Link>
      <h1>Platform revenue</h1>
      <form className={styles.filters} action="/admin/revenue" method="get">
        <label>From <input type="date" name="from" defaultValue={from} required /></label>
        <label>Through <input type="date" name="through" defaultValue={through} required /></label>
        <button className="btn btn-outline-dark" type="submit">Apply dates</button>
        {report && <Link href={`/admin/revenue/export?${period}`} className="btn btn-outline-dark">Download CSV</Link>}
      </form>
      <p className={styles.dateNote}>Dates and times are shown in SAST.</p>
      {invalidRange && <p className="form-error" role="alert">The end date must be on or after the start date.</p>}
      {!invalidRange && !report && <p className="form-error" role="alert">The revenue report is unavailable. Try again later.</p>}
      {report && totals && <>
        <dl className={styles.totals}>
          <div><dt>Gross platform revenue collected</dt><dd>{money.format(totals.platform_commission + totals.wallet_commission + totals.instant_withdrawal_fee)}</dd></div>
          {Object.entries(labels).map(([kind, label]) => (
            <div key={kind}><dt>{label}</dt><dd>{money.format(totals[kind as keyof typeof labels])}</dd></div>
          ))}
          <div><dt>Outstanding commission · current balance</dt><dd>{money.format(report.outstanding_commission)}</dd></div>
        </dl>
        <p>Gross revenue includes collected commission and successful instant withdrawal fees. Payment exceptions cover payments flagged for refund or recorded as duplicates. Confirmed refunds, chargebacks and Paystack processing costs are unavailable in this report.</p>
        <h2>Transaction details</h2>
        {report.entries.length === 0 ? <p>{totals.entry_count ? "No entries on this page." : "No entries in this period."}</p> :
          <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Revenue transactions">
            <table className={styles.table}>
              <thead><tr><th scope="col">Date and time</th><th scope="col">Type</th><th scope="col">Amount</th><th scope="col">Reference</th><th scope="col">Job ID</th></tr></thead>
              <tbody>{report.entries.map(entry => (
                <tr key={`${entry.kind}-${entry.id}`}>
                  <td>{reportTime.format(new Date(entry.occurred_at))}</td><td>{labels[entry.kind]}</td>
                  <td>{money.format(entry.amount_zar)}</td><td>{entry.reference ?? entry.id}</td><td>{entry.job_id ?? "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>}
        <nav className={styles.filters} aria-label="Revenue pages">
          {page > 1 && <Link className="btn btn-outline-dark" href={`/admin/revenue?${period}&page=${page - 1}`}>Previous</Link>}
          {offset + pageSize < totals.entry_count && <Link className="btn btn-outline-dark" href={`/admin/revenue?${period}&page=${page + 1}`}>Next</Link>}
        </nav>
      </>}
    </main>
  );
}
