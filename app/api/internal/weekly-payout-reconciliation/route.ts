import { runStagingWeeklyPayouts } from "@/lib/paystack/weekly-payouts";

export const runtime = "nodejs";

export function POST(request: Request) {
  return runStagingWeeklyPayouts(request, "reconcile");
}
