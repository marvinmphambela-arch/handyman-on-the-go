import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { liveBookingSettings } from "@/lib/paystack/live-booking-config";
import { livePayoutPilot } from "@/lib/paystack/live-payout-pilot";
import { dateRange, labels, money, pageSize, reportTime, type RevenueReport } from "./report";
import styles from "./revenue.module.css";

type Query = { from?: string; through?: string; page?: string; launchCredit?: string; referralBudget?: string };

type LaunchCreditStatus = {
  starts_at: string | null;
  reserved_count: number;
  awarded_count: number;
  spent_zar: number;
};
type ReferralCampaign = {
  starts_at: string | null;
  budget_zar: number;
  credited_zar: number;
  participants: number;
  referrals: number;
};

const transactionLabels: Record<keyof typeof labels, string> = {
  platform_commission: "Platform earnings service fee",
  wallet_commission: "Access Wallet service fee",
  promotional_commission: "Service fee covered by promo credit",
  instant_withdrawal_fee: "Instant withdrawal fee",
  customer_payment: "Verified customer payment",
  payment_needs_review: "Payment exception"
};

async function startLaunchCredit() {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_start_handyman_launch_credit");
  redirect(error ? "/admin/revenue?launchCredit=error" : "/admin/revenue");
}

async function saveReferralBudget(formData: FormData) {
  "use server";
  const budget = formData.get("budget");
  if (typeof budget !== "string" || !/^\d{1,10}$/.test(budget) || Number(budget) > 2147483647) {
    redirect("/admin/revenue?referralBudget=error");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_handyman_referral_budget", { p_budget_zar: Number(budget) });
  redirect(`/admin/revenue?referralBudget=${error ? "error" : "saved"}#referral-pilot`);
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
  const [result, launchCreditResult, referralCampaignResult] = await Promise.all([
    invalidRange ? null : supabase.rpc("admin_platform_revenue", {
      p_from: from, p_through: through, p_limit: pageSize, p_offset: offset
    }),
    supabase.rpc("admin_handyman_launch_credit_status"),
    supabase.rpc("admin_handyman_referral_status")
  ]);
  const report = result?.data as RevenueReport | null;
  const totals = report?.totals;
  const launchCredit = launchCreditResult.data as LaunchCreditStatus | null;
  const referral = referralCampaignResult.data as ReferralCampaign | null;
  const rollout = liveBookingSettings();
  const pilot = rollout.checkoutEnabled || !rollout.liveTransferKey ? null : livePayoutPilot();
  const pilotChargeZar = Number(process.env.PAYSTACK_LIVE_PILOT_CHARGE_ZAR);
  const pilotJobId = pilot
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pilot.jobId)
    && Number.isSafeInteger(pilotChargeZar) && pilotChargeZar > 0 ? pilot.jobId : null;
  const checkoutNeedsAttention = !rollout.checkoutEnabled && !pilotJobId;
  const checkoutStatus = rollout.checkoutEnabled
    ? "Live checkout enabled"
    : pilotJobId ? "Live checkout limited to the pilot booking" : "Live checkout needs attention";
  const checkoutIssues = [
    { name: "PAYSTACK_LIVE_BOOKING_PAYMENTS_ENABLED", ready: rollout.bookingPaymentsFlag, instruction: "Set to true" },
    { name: "PAYSTACK_LIVE_BOOKING_PAYOUTS_ENABLED", ready: rollout.bookingPayoutsFlag, instruction: "Set to true" },
    { name: "PAYSTACK_SECRET_KEY", ready: rollout.livePaymentKey, instruction: "Live key required" },
    { name: "PAYSTACK_TRANSFER_SECRET_KEY", ready: rollout.liveTransferKey, instruction: "Live key required" },
  ].filter(setting => !setting.ready);

  return (
    <main className={`container ${styles.report}`}>
      <Link href="/admin" className="btn btn-outline-dark">Back to admin</Link>
      <h1>Platform revenue</h1>
      <section className="request-card" id="live-booking-checkout">
        <h2 className={styles.checkoutStatus}>{checkoutStatus}</h2>
        {pilotJobId && <p className={styles.pilotJob}>Booking ID <code>{pilotJobId}</code></p>}
        {checkoutNeedsAttention && <>
          <p>Check these Paystack settings in Render.</p>
          <dl className={`${styles.totals} ${styles.checkoutChecks}`}>
            {checkoutIssues.map(({ name, instruction }) => (
              <div key={name}><dt><code>{name}</code></dt><dd>{instruction}</dd></div>
            ))}
          </dl>
        </>}
      </section>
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
      {referral && <section className="request-card" id="referral-pilot">
        <h2>Handyman referral pilot</h2>
        <p>Each qualifying referral earns the referrer R50 in Access Wallet credit.</p>
        <dl className={styles.totals}>
          <div><dt>Handymen opted in</dt><dd>{referral.participants}</dd></div>
          <div><dt>Referred sign-ups</dt><dd>{referral.referrals}</dd></div>
          <div><dt>Credit issued</dt><dd>{money.format(referral.credited_zar)}</dd></div>
          <div><dt>Credit available</dt><dd>{money.format(referral.budget_zar - referral.credited_zar)}</dd></div>
        </dl>
        {query.referralBudget === "error" && <p className="form-error" role="alert">Enter a budget that covers the credit already issued. The minimum to start is R50.</p>}
        {query.referralBudget === "saved" && <p role="status">Referral budget saved.</p>}
        <form className={styles.filters} action={saveReferralBudget}>
          <label>Total credit budget (R)
            <input name="budget" type="number" min={referral.starts_at ? referral.credited_zar : 50}
              max={2147483647} step={1} defaultValue={referral.starts_at ? referral.budget_zar : undefined} required />
          </label>
          <button className="btn btn-orange" type="submit">{referral.starts_at ? "Save budget" : "Start referral pilot"}</button>
        </form>
        {referral.starts_at && <p>To pause new rewards, set the budget to the credit already issued.</p>}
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
        <section className={styles.transactions} aria-labelledby="revenue-transactions">
          <h2 id="revenue-transactions">Transaction details</h2>
          {report.entries.length === 0 ? <p>{totals.entry_count ? "No entries on this page." : "No entries in this period."}</p> : (
            <table className={styles.table} role="table" aria-labelledby="revenue-transactions">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">Transaction</th>
                  <th scope="col" role="columnheader" className={styles.amount}>Amount</th>
                  <th scope="col" role="columnheader" className={styles.dateColumn}>Date and time</th>
                  <th scope="col" role="columnheader" className={styles.referenceColumn}>References</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {report.entries.map(entry => (
                  <tr key={`${entry.kind}-${entry.id}`} role="row">
                    <th scope="row" role="rowheader">{transactionLabels[entry.kind]}</th>
                    <td role="cell" className={styles.amount}>{money.format(entry.amount_zar)}</td>
                    <td role="cell" className={styles.transactionTime}>
                      <time dateTime={entry.occurred_at}>{reportTime.format(new Date(entry.occurred_at))}</time>
                    </td>
                    <td role="cell" className={styles.referenceCell}>
                      <details className={styles.references}>
                        <summary>View references</summary>
                        <dl className={styles.referenceList}>
                          <div><dt>Reference</dt><dd><code>{entry.reference ?? entry.id}</code></dd></div>
                          <div><dt>Job ID</dt><dd>{entry.job_id ? <code>{entry.job_id}</code> : "No linked job"}</dd></div>
                        </dl>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(page > 1 || offset + pageSize < totals.entry_count) && (
            <nav className={styles.filters} aria-label="Revenue pages">
              {page > 1 && <Link className="btn btn-outline-dark" href={`/admin/revenue?${period}&page=${page - 1}`}>Previous</Link>}
              {offset + pageSize < totals.entry_count && <Link className="btn btn-outline-dark" href={`/admin/revenue?${period}&page=${page + 1}`}>Next</Link>}
            </nav>
          )}
        </section>
      </>}
    </main>
  );
}
