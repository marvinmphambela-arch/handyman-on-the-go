import { csvDocument } from "@/lib/csv";
import { areaReportMetrics, getHandymanAreaReport, missingServiceArea } from "../report";

export async function GET() {
  const report = await getHandymanAreaReport();
  const headers = { "Cache-Control": "private, no-store" };
  if (report.status === "signed-out") return new Response("Sign in to download the report.", { status: 401, headers });
  if (report.status === "forbidden") return new Response("Admin access is required.", { status: 403, headers });
  if (report.status === "unavailable") return new Response("The area report is unavailable.", { status: 503, headers });

  const rows = [
    ["service_area", ...areaReportMetrics.map(metric => metric.key)],
    ...report.rows.map(row => [
      row.service_area ?? missingServiceArea,
      ...areaReportMetrics.map(metric => String(row[metric.key])),
    ]),
  ];

  return new Response(csvDocument(rows), {
    headers: {
      ...headers,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="hgo-handymen-by-service-area.csv"',
    },
  });
}
