import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { verifyLiveBookingPayment } from "@/lib/paystack/live-booking-payments";

export function livePayoutPilot() {
  const paymentKey = process.env.PAYSTACK_SECRET_KEY;
  const jobId = process.env.PAYSTACK_LIVE_PILOT_JOB_ID;
  const handymanId = process.env.PAYSTACK_LIVE_PAYOUT_PILOT_HANDYMAN_ID;
  const maxZar = Number(process.env.PAYSTACK_LIVE_PAYOUT_PILOT_MAX_ZAR);
  const startsAt = Date.parse(process.env.PAYSTACK_LIVE_PAYOUT_PILOT_STARTS_AT ?? "");
  if (!paymentKey?.startsWith("sk_live_") || !jobId || !handymanId
      || !Number.isSafeInteger(maxZar) || maxZar <= 0
      || !Number.isFinite(startsAt) || startsAt > Date.now()) return null;
  return { paymentKey, jobId, handymanId, maxZar, startsAt };
}

export async function verifyLivePayoutFunding(
  admin: ReturnType<typeof createAdminClient>,
  payoutId: string,
  scope: NonNullable<ReturnType<typeof livePayoutPilot>> | "bookings",
) {
  const pilot = scope === "bookings" ? null : scope;
  const { data: payout, error: payoutError } = await admin.from("handyman_payout_requests")
    .select("handyman_id, gross_amount_zar, requested_at, paystack_domain")
    .eq("id", payoutId).single();
  if (payoutError) throw payoutError;
  if (!pilot && payout.paystack_domain !== "live") {
    throw new Error("This withdrawal needs its original payout configuration.");
  }
  if (pilot && (payout.handyman_id !== pilot.handymanId
      || !(Date.parse(payout.requested_at) >= pilot.startsAt)
      || !(Number(payout.gross_amount_zar) <= pilot.maxZar))) {
    throw new Error("This payout is outside the live pilot.");
  }

  const { data: allocations, error: allocationError } = await admin.from("handyman_payout_request_earnings")
    .select("earning_id, amount_zar").eq("payout_request_id", payoutId);
  if (allocationError || !allocations.length
      || allocations.reduce((sum, row) => sum + Number(row.amount_zar), 0) !== Number(payout.gross_amount_zar)) {
    throw new Error("Could not verify the earnings reserved for this payout.");
  }

  const { data: earnings, error: earningsError } = await admin.from("handyman_earnings")
    .select("id, job_id, labour_amount_zar").eq("handyman_id", payout.handyman_id)
    .in("id", allocations.map(row => row.earning_id));
  if (earningsError || earnings.length !== allocations.length
      || (pilot && earnings.some(earning => earning.job_id !== pilot.jobId))) {
    throw new Error("Could not verify the jobs funding this payout.");
  }

  let paymentQuery = admin.from("customer_job_payments")
    .select("id, job_id, customer_id, handyman_id, payment_reference, amount_zar, currency, paid_at")
    .eq("status", "paid").eq("handyman_id", payout.handyman_id)
    .in("job_id", earnings.map(row => row.job_id));
  if (!pilot) paymentQuery = paymentQuery.not("verified_live_at", "is", null);
  const { data: payments, error: paymentError } = await paymentQuery;
  if (paymentError || payments.length !== earnings.length) {
    throw new Error("Each reserved earning must have a confirmed customer payment.");
  }

  const labourByJob = new Map(earnings.map(earning => [earning.job_id, earning.labour_amount_zar]));
  for (const payment of payments) {
    if (!pilot) {
      if (payment.amount_zar !== labourByJob.get(payment.job_id) || !await verifyLiveBookingPayment(payment)) {
        throw new Error("Paystack could not confirm the live payment funding this withdrawal.");
      }
      continue;
    }
    if (!(Date.parse(payment.paid_at ?? "") >= pilot.startsAt)) {
      throw new Error("This withdrawal includes earnings from before the live pilot.");
    }
    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.payment_reference)}`,
      { headers: { Authorization: `Bearer ${pilot.paymentKey}` }, cache: "no-store", signal: AbortSignal.timeout(10000) },
    );
    const result = await response.json().catch(() => null);
    const transaction = result?.data;
    if (!response.ok || result?.status !== true || transaction?.domain !== "live"
        || transaction.status !== "success" || transaction.currency !== "ZAR"
        || transaction.reference !== payment.payment_reference
        || transaction.amount !== Number(payment.amount_zar) * 100
        || transaction.metadata?.payment_id !== payment.id
        || transaction.metadata?.job_id !== payment.job_id
        || transaction.metadata?.handyman_id !== pilot.handymanId
        || transaction.metadata?.purpose !== "customer_job_payment") {
      throw new Error("Paystack could not verify a matching live payment for this withdrawal.");
    }
  }
}
