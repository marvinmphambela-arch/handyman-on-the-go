import { csvDocument } from "@/lib/csv";
import { getWebsiteAnalytics, readTimeRange, websiteMetrics } from "../report";

export async function GET(request: Request) {
  const days = readTimeRange(new URL(request.url).searchParams.get("days"));
  const result = await getWebsiteAnalytics(days);
  const headers = { "Cache-Control": "private, no-store" };
  if (result.status === "signed-out") return new Response("Sign in to download the report.", { status: 401, headers });
  if (result.status === "forbidden") return new Response("Admin access is required.", { status: 403, headers });
  if (result.status !== "ok") return new Response("Website analytics is unavailable.", { status: 503, headers });

  const rows = [
    ["source", "medium", "campaign", "reel", "landing_page", ...websiteMetrics.map(metric => metric.key)],
    ...result.report.campaigns.map(row => [
      row.source, row.medium, row.campaign, row.content, row.landing_page,
      ...websiteMetrics.map(metric => String(row[metric.key])),
    ]),
  ];
  return new Response(csvDocument(rows), {
    headers: {
      ...headers,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hgo-website-analytics-${days}-days.csv"`,
    },
  });
}
