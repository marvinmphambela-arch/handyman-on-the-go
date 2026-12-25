import { runWeeklyPayouts } from "@/lib/paystack/weekly-payouts";

export const runtime = "nodejs";

export function POST(request: Request) {
  return runWeeklyPayouts(request, "reconcile");
}
