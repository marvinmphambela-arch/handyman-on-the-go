import Link from "next/link";
import { redirect } from "next/navigation";
import { getWebsiteAnalytics, readTimeRange, timeRanges, websiteMetrics } from "./report";
import layout from "../handymen/areas/areas.module.css";
import styles from "./website-analytics.module.css";

export const metadata = { title: "Website analytics | HGO Admin" };

const dateLabel = new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", timeZone: "UTC" });
const pageLabels: Record<string, string> = {
  "/": "Home",
  "/login": "Sign in",
  "/signup": "Sign up",
  "/request": "Post a job",
  "/help": "Help",
  "/policies": "Policies",
};
const sourceNames = new Map([
  ["direct", "Direct"],
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["google", "Google"],
  ["referral", "Other referral"],
]);

function displayDate(day: string) {
  return dateLabel.format(new Date(day + "T00:00:00Z"));
}

export default async function WebsiteAnalyticsPage({ searchParams }: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const days = readTimeRange((await searchParams).days);
  const result = await getWebsiteAnalytics(days);
  if (result.status === "signed-out") redirect("/login");
  if (result.status === "forbidden") redirect("/account");
  const report = result.status === "ok" ? result.report : null;
  const peakVisits = Math.max(1, ...(report?.by_day.map(day => day.visits) ?? []));

  return <main className={`container ${layout.report}`}>
    <nav aria-label="Admin navigation">
      <Link href="/admin#overview" className="btn btn-outline-dark">Back to Platform Overview</Link>
    </nav>
    <header className={layout.heading}>
      <div>
        <h1>Website analytics</h1>
        <p>See where visits to HGO came from and which visits led to sign-ups, job posts and bookings.</p>
      </div>
      {report && <a className="btn btn-outline-dark" href={`/admin/website-analytics/export?days=${days}`}>Download CSV</a>}
    </header>

    {result.status === "setup-required" && <p className="request-card">
      Website analytics will start collecting visits once the database update is applied.
    </p>}
    {result.status === "unavailable" && <p className="form-error" role="alert">
      Website analytics is temporarily unavailable. Refresh the page to try again.
    </p>}
    {report && <>
      <nav className={styles.ranges} aria-label="Date range">
        {timeRanges.map(range => <Link
          key={range}
          prefetch={false}
          href={`/admin/website-analytics?days=${range}`}
          className={`btn ${range === days ? "btn-navy" : "btn-outline-dark"}`}
          aria-current={range === days ? "page" : undefined}
        >Last {range} days</Link>)}
      </nav>

      <dl className={styles.metrics}>{websiteMetrics.map(metric => <div className="request-card" key={metric.key}>
        <dt>{metric.label}</dt>
        <dd>{report[metric.key].toLocaleString("en-ZA")}</dd>
      </div>)}</dl>

      {report.visits === 0 ? <p className="request-card">No website visits have been recorded for this period.</p> : <>
        <section className={`request-card ${styles.daily}`} aria-labelledby="website-visits-by-day">
          <h2 id="website-visits-by-day">Visits by day</h2>
          <div className={styles.chart} aria-hidden="true">
            {report.by_day.map(day => <div key={day.day}>
              <span title={`${displayDate(day.day)} · ${day.visits} visits`}
                style={{ height: `${day.visits / peakVisits * 100}%` }} />
            </div>)}
          </div>
          <details>
            <summary>Daily counts (SAST)</summary>
            <dl className={styles.days}>{report.by_day.map(day => <div key={day.day}>
              <dt>{displayDate(day.day)}</dt><dd>{day.visits.toLocaleString("en-ZA")}</dd>
            </div>)}</dl>
          </details>
        </section>

        <section className={styles.breakdown} aria-labelledby="website-traffic">
          <h2 id="website-traffic">Traffic sources and campaigns</h2>
          <p>The date range uses the day of the visit in South Africa. A booking is counted once when an offer is accepted.</p>
          {report.campaign_count > report.campaigns.length && <p>Showing the {report.campaigns.length} busiest groups.</p>}
          <table className={layout.table} role="table" aria-label="Website traffic by source and campaign">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">Source and entry page</th>
              {websiteMetrics.map(metric => <th key={metric.key} scope="col" role="columnheader">{metric.label}</th>)}
            </tr></thead>
            <tbody role="rowgroup">{report.campaigns.map(row => <tr
              role="row"
              key={JSON.stringify([row.source, row.medium, row.campaign, row.content, row.landing_page])}
            >
              <th scope="row" role="rowheader">
                <div>{sourceNames.get(row.source) ?? row.source}{row.medium && ` · ${row.medium}`}</div>
                {row.campaign && <small className={styles.campaign}>{row.campaign}</small>}
                {row.content && <small className={styles.campaign}>{row.content}</small>}
                <small className={styles.campaign}>{pageLabels[row.landing_page] ?? row.landing_page}</small>
              </th>
              {websiteMetrics.map(metric => <td key={metric.key} role="cell">
                <span className={layout.metricLabel} aria-hidden="true">{metric.label}</span>
                {row[metric.key].toLocaleString("en-ZA")}
              </td>)}
            </tr>)}</tbody>
          </table>
        </section>
      </>}
    </>}
  </main>;
}
