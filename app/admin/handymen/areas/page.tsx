import Link from "next/link";
import { redirect } from "next/navigation";
import { areaReportMetrics, getHandymanAreaReport, missingServiceArea } from "./report";
import styles from "./areas.module.css";

export const metadata = { title: "Handymen by service area | HGO Admin" };

export default async function HandymanAreaReportPage() {
  const report = await getHandymanAreaReport();
  if (report.status === "signed-out") redirect("/login");
  if (report.status === "forbidden") redirect("/account");

  return <main className={`container ${styles.report}`}>
    <nav aria-label="Admin navigation">
      <Link href="/admin#overview" className="btn btn-outline-dark">Back to Platform Overview</Link>
    </nav>
    <header className={styles.heading}>
      <div>
        <h1>Handymen by service area</h1>
        <p>Each area counts the handymen who selected it. A handyman can appear in several areas. Under review is included in Not verified.</p>
      </div>
      {report.status === "ok" && <a href="/admin/handymen/areas/export" className="btn btn-outline-dark">Download CSV</a>}
    </header>

    {report.status === "unavailable" ? <p className="form-error" role="alert">The area report is unavailable. Refresh the page to try again.</p>
      : report.rows.length === 0 ? <p className="request-card">No registered handymen yet.</p>
      : <table className={styles.table} role="table" aria-label="Handymen by service area">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">Service area</th>
            {areaReportMetrics.map(metric => <th key={metric.key} scope="col" role="columnheader">{metric.label}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {report.rows.map(row => <tr key={row.service_area ?? ""} role="row">
            <th scope="row" role="rowheader">{row.service_area ?? missingServiceArea}</th>
            {areaReportMetrics.map(metric => <td key={metric.key} role="cell">
              <span className={styles.metricLabel} aria-hidden="true">{metric.label}</span>
              <span className={metric.key === "verified_and_available" ? styles.available : undefined}>
                {row[metric.key].toLocaleString("en-ZA")}
              </span>
            </td>)}
          </tr>)}
        </tbody>
      </table>}
  </main>;
}
