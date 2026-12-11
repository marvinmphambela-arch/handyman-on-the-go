import { createClient } from "@/lib/supabase/server";
import { csvCell, dateRange, exportLimit, labels, type RevenueReport } from "../report";

export async function GET(request: Request) {
  const supabase = await createClient();
  const params = new URL(request.url).searchParams;
  const { from, through } = dateRange(params.get("from"), params.get("through"));
  if (from > through) return new Response("Choose a valid reporting period.", { status: 400 });

  const { data, error } = await supabase.rpc("admin_platform_revenue", {
    p_from: from, p_through: through, p_limit: exportLimit, p_offset: 0
  });
  if (error || !data) {
    return new Response("The revenue report could not be exported.", {
      status: error?.code === "42501" ? 403 : 503
    });
  }

  const report = data as RevenueReport;
  if (report.totals.entry_count > exportLimit) {
    return new Response("Choose a shorter reporting period to export all matching entries.", { status: 422 });
  }
  const rows = [
    ["Timestamp (UTC)", "Type", "Amount (ZAR)", "Job ID", "Reference", "Record ID"],
    ...report.entries.map(entry => [
      entry.occurred_at, labels[entry.kind], entry.amount_zar.toFixed(2),
      entry.job_id ?? "", entry.reference ?? "", entry.id
    ])
  ];
  return new Response("\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hgo-revenue-${from}-to-${through}.csv"`,
      "Cache-Control": "private, no-store"
    }
  });
}
