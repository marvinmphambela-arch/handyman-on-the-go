import "server-only";

import { NextResponse } from "next/server";
import type { createAdminClient } from "@/lib/supabase/admin";
import { getOrCreatePayoutRecipient } from "@/lib/paystack/payout-recipients";

type AdminClient = ReturnType<typeof createAdminClient>;
type Payment = {
  id: string;
  job_id: string;
  customer_id: string;
  handyman_id: string;
  amount_zar: number;
  currency: string;
  payment_reference: string;
};

function paymentMetadata(payment: Payment) {
  return {
    purpose: "customer_job_payment",
    payment_id: payment.id,
    job_id: payment.job_id,
    customer_id: payment.customer_id,
    handyman_id: payment.handyman_id,
    amount_zar: payment.amount_zar
  };
}

function checkoutUrl(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.origin === "https://checkout.paystack.com" && !url.username && !url.password
      ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function verifyLiveBookingPayment(payment: Payment) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret?.startsWith("sk_live_")) throw new Error("Live payment verification is unavailable.");
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.payment_reference)}`,
    { headers: { Authorization: `Bearer ${secret}` }, cache: "no-store", signal: AbortSignal.timeout(10000) }
  );
  const verification = await response.json().catch(() => null);
  if (!response.ok || verification?.status !== true) throw new Error("Paystack payment verification is unavailable.");
  const transaction = verification.data;
  if (transaction?.status !== "success") return false;

  const expectedMetadata = paymentMetadata(payment);
  if (transaction.domain !== "live" || transaction.reference !== payment.payment_reference
    || transaction.currency !== "ZAR" || payment.currency !== "ZAR" || transaction.amount !== payment.amount_zar * 100
    || Object.entries(expectedMetadata).some(([key, value]) => transaction.metadata?.[key] !== value)) {
    throw new Error("Verified Paystack payment differs from the saved checkout.");
  }
  return true;
}

export async function recordVerifiedLiveBookingPayment(admin: AdminClient, payment: Payment) {
  if (!await verifyLiveBookingPayment(payment)) return null;
  const { data, error } = await admin.rpc("record_live_booking_payment", {
    p_reference: payment.payment_reference, p_amount_zar: payment.amount_zar
  });
  if (error) throw error;
  return data as "paid" | "duplicate_paid" | "refund_required";
}

export async function initializeLiveBookingPayment(
  admin: AdminClient,
  input: { jobId: string; customerId: string; handymanId: string; amountZar: number; email: string; siteUrl: string; secret: string }
) {
  let recipientCode: string | null;
  try {
    recipientCode = await getOrCreatePayoutRecipient(admin, input.handymanId, true);
  } catch {
    return NextResponse.json({ error: "This handyman’s payout account could not be verified. Please contact HGO support." }, { status: 409 });
  }

  const { data: attempt, error } = await admin.rpc("reserve_live_booking_checkout", {
    p_job_id: input.jobId,
    p_customer_id: input.customerId,
    p_handyman_id: input.handymanId,
    p_amount_zar: input.amountZar,
    p_recipient_code: recipientCode ?? null
  });
  if (error) throw error;
  if (attempt.outcome === "paid") return NextResponse.json({ alreadyPaid: true });
  if (attempt.outcome === "review") {
    return NextResponse.json({ error: "An earlier payment needs review. Please contact HGO support." }, { status: 409 });
  }
  if (attempt.outcome === "ineligible") {
    return NextResponse.json({
      error: recipientCode ? "This booking is no longer eligible for checkout." : "This handyman needs to set up their payout account before you can pay."
    }, { status: 409 });
  }

  const payment = {
    id: attempt.payment_id,
    job_id: input.jobId,
    customer_id: input.customerId,
    handyman_id: input.handymanId,
    amount_zar: input.amountZar,
    currency: "ZAR",
    payment_reference: attempt.reference
  };
  if (attempt.outcome === "pending") {
    const { data: link, error: linkError } = await admin.from("live_booking_checkout_links")
      .select("authorization_url").eq("payment_id", payment.id).maybeSingle();
    if (linkError) throw linkError;
    const authorizationUrl = checkoutUrl(link?.authorization_url);
    if (!authorizationUrl) {
      return NextResponse.json({
        error: "A checkout is already starting or awaiting confirmation. Try again shortly, or contact HGO support if this continues."
      }, { status: 409 });
    }

    const receipt = await recordVerifiedLiveBookingPayment(admin, payment);
    if (receipt === "paid") return NextResponse.json({ alreadyPaid: true });
    if (receipt) {
      return NextResponse.json({ error: "Paystack received this payment and HGO needs to review it. Please contact support." }, { status: 409 });
    }
    return NextResponse.json({ authorizationUrl });
  }

  if (attempt.outcome !== "created") throw new Error("Unexpected live checkout reservation.");
  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${input.secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: input.email,
      amount: String(payment.amount_zar * 100),
      currency: "ZAR",
      reference: payment.payment_reference,
      callback_url: new URL("/api/paystack/job-payment/callback", input.siteUrl).toString(),
      metadata: paymentMetadata(payment)
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000)
  });
  const result = await response.json().catch(() => null);
  const authorizationUrl = checkoutUrl(result?.data?.authorization_url);
  if (!response.ok || result?.status !== true || result.data?.reference !== payment.payment_reference || !authorizationUrl) {
    // Preserve the reference when Paystack might have created the checkout.
    return NextResponse.json({ error: "Paystack could not confirm checkout. Please contact HGO support." }, { status: 502 });
  }
  const { error: saveError } = await admin.from("live_booking_checkout_links")
    .insert({ payment_id: payment.id, authorization_url: authorizationUrl });
  if (saveError) throw saveError;
  return NextResponse.json({ authorizationUrl });
}
