import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";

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
  pilot: NonNullable<ReturnType<typeof livePayoutPilot>>,
) {
  const { data: payout, error: payoutError } = await admin.from("handyman_payout_requests")
    .select("handyman_id, gross_amount_zar, requested_at")
    .eq("id", payoutId).single();
  if (payoutError || payout.handyman_id !== pilot.handymanId
      || !(Date.parse(payout.requested_at) >= pilot.startsAt)
      || !(Number(payout.gross_amount_zar) <= pilot.maxZar)) {
    throw new Error("This payout is outside the live pilot.");
  }

  const { data: allocations, error: allocationError } = await admin.from("handyman_payout_request_earnings")
    .select("earning_id, amount_zar").eq("payout_request_id", payoutId);
  if (allocationError || !allocations.length
      || allocations.reduce((sum, row) => sum + Number(row.amount_zar), 0) !== Number(payout.gross_amount_zar)) {
    throw new Error("Could not verify the earnings reserved for this payout.");
  }

  const { data: earnings, error: earningsError } = await admin.from("handyman_earnings")
    .select("id, job_id").eq("handyman_id", pilot.handymanId)
    .in("id", allocations.map(row => row.earning_id));
  if (earningsError || earnings.length !== allocations.length
      || earnings.some(earning => earning.job_id !== pilot.jobId)) {
    throw new Error("Could not verify the jobs funding this payout.");
  }

  const { data: payments, error: paymentError } = await admin.from("customer_job_payments")
    .select("id, job_id, payment_reference, amount_zar, paid_at")
    .eq("status", "paid").eq("handyman_id", pilot.handymanId)
    .in("job_id", earnings.map(row => row.job_id));
  if (paymentError || payments.length !== earnings.length) {
    throw new Error("Each reserved earning must have a confirmed customer payment.");
  }

  for (const payment of payments) {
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
