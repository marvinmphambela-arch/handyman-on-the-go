import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dateRange, labels, money, pageSize, reportTime, type RevenueReport } from "./report";
import styles from "./revenue.module.css";

type Query = { from?: string; through?: string; page?: string; launchCredit?: string };

type LaunchCreditStatus = {
  starts_at: string | null;
  reserved_count: number;
  awarded_count: number;
  spent_zar: number;
};

async function startLaunchCredit() {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_start_handyman_launch_credit");
  redirect(error ? "/admin/revenue?launchCredit=error" : "/admin/revenue");
}

export default async function AdminRevenue({ searchParams }: { searchParams: Promise<Query> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/account");

  const query = await searchParams;
  const { from, through } = dateRange(query.from, query.through);
  const requestedPage = Number(query.page);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1000000 ? requestedPage : 1;
  const offset = (page - 1) * pageSize;
  const period = new URLSearchParams({ from, through }).toString();
  const invalidRange = from > through;
  const [result, launchCreditResult] = await Promise.all([
    invalidRange ? null : supabase.rpc("admin_platform_revenue", {
      p_from: from, p_through: through, p_limit: pageSize, p_offset: offset
    }),
    supabase.rpc("admin_handyman_launch_credit_status")
  ]);
  const report = result?.data as RevenueReport | null;
  const totals = report?.totals;
  const launchCredit = launchCreditResult.data as LaunchCreditStatus | null;

  return (
    <main className={`container ${styles.report}`}>
      <Link href="/admin" className="btn btn-outline-dark">Back to admin</Link>
      <h1>Platform revenue</h1>
      {query.launchCredit === "error" && <p className="form-error" role="alert">The sign-up promotion could not be started. Try again.</p>}
      {launchCredit && <section className="request-card">
        <h2>Handyman sign-up promotion</h2>
        {launchCredit.starts_at
          ? <p>Started {reportTime.format(new Date(launchCredit.starts_at))} SAST.</p>
          : <p>Starting the promotion reserves places for the first 500 new handymen who confirm their email. Each receives R100 after identity approval. Total promotional credit is capped at R50,000.</p>}
        <dl className={styles.totals}>
          <div><dt>Places reserved</dt><dd>{launchCredit.reserved_count} / 500</dd></div>
          <div><dt>Credits awarded</dt><dd>{money.format(launchCredit.awarded_count * 100)}</dd></div>
          <div><dt>Credits used</dt><dd>{money.format(launchCredit.spent_zar)}</dd></div>
        </dl>
        {!launchCredit.starts_at && <form action={startLaunchCredit}>
          <button className="btn btn-orange" type="submit">Start sign-up promotion</button>
        </form>}
      </section>}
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
          {Object.entries(labels).map(([kind, label]) => {
            const amount = totals[kind as keyof typeof labels];
            return amount === undefined ? null : (
              <div key={kind}><dt>{label}</dt><dd>{money.format(amount)}</dd></div>
            );
          })}
          <div><dt>Outstanding service fees · current balance</dt><dd>{money.format(report.outstanding_commission)}</dd></div>
        </dl>
        <p>Gross revenue includes collected service fees and successful instant withdrawal fees. Payment exceptions cover payments flagged for refund or recorded as duplicates. Confirmed refunds, chargebacks and Paystack processing costs are unavailable in this report.</p>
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
