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
type SavedPayment = Payment & { status: string };
type CheckoutInput = {
  jobId: string;
  customerId: string;
  handymanId: string;
  amountZar: number;
  email: string;
  siteUrl: string;
  secret: string;
};

const paymentFields = "id, job_id, customer_id, handyman_id, amount_zar, currency, payment_reference, status";
const reviewMessage = "An earlier payment needs review. Use Get help on this booking.";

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

async function liveBookingPaymentStatus(payment: Payment) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret?.startsWith("sk_live_")) throw new Error("Live payment verification is unavailable.");
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.payment_reference)}`,
    { headers: { Authorization: `Bearer ${secret}` }, cache: "no-store", signal: AbortSignal.timeout(10000) }
  );
  const verification = await response.json().catch(() => null);
  if (
    [400, 404].includes(response.status) && verification?.status === false
    && (verification.code === "transaction_not_found"
      || /^transaction reference not found[.!]?$/i.test(verification.message ?? ""))
  ) return "not_found";
  if (!response.ok || verification?.status !== true) throw new Error("Paystack payment verification is unavailable.");
  const transaction = verification.data;
  if (transaction?.status !== "success") {
    return ["abandoned", "failed", "ongoing", "pending", "queued", "reversed"].includes(transaction?.status)
      ? transaction.status : "unknown";
  }

  const expectedMetadata = paymentMetadata(payment);
  const pilotReference = payment.payment_reference.startsWith("hgo_live_");
  if (transaction.domain !== "live" || transaction.reference !== payment.payment_reference
    || transaction.currency !== "ZAR" || payment.currency !== "ZAR" || transaction.amount !== payment.amount_zar * 100
    || Object.entries(expectedMetadata).some(([key, value]) => {
      const actual = transaction.metadata?.[key];
      if (pilotReference && key === "amount_zar" && typeof actual === "string") return Number(actual) !== value;
      return actual !== value;
    })) {
    throw new Error("Verified Paystack payment differs from the saved checkout.");
  }
  return "success";
}

export async function verifyLiveBookingPayment(payment: Payment) {
  const status = await liveBookingPaymentStatus(payment);
  if (status === "not_found") throw new Error("Paystack could not find the saved checkout.");
  return status === "success";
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
  input: CheckoutInput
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
  return startLiveCheckout(admin, payment, input);
}

async function startLiveCheckout(admin: AdminClient, payment: Payment, input: CheckoutInput) {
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
    .upsert({ payment_id: payment.id, authorization_url: authorizationUrl }, {
      onConflict: "payment_id", ignoreDuplicates: true
    });
  if (saveError) throw saveError;
  return NextResponse.json({ authorizationUrl });
}

function paymentReview(error = reviewMessage) {
  return NextResponse.json({ error, paymentStatus: "review" }, { status: 409 });
}

function checkAgain(error: string, status = 409) {
  return NextResponse.json({ error, paymentStatus: "check" }, { status });
}

export async function initializePilotBookingPayment(admin: AdminClient, input: CheckoutInput & { checkOnly: boolean }) {
  const reference = `hgo_live_${input.jobId.replaceAll("-", "")}`;
  if (!input.checkOnly) {
    const { data: created, error } = await admin.from("customer_job_payments")
      .upsert({
        job_id: input.jobId,
        customer_id: input.customerId,
        handyman_id: input.handymanId,
        amount_zar: input.amountZar,
        currency: "ZAR",
        payment_reference: reference,
        status: "pending"
      }, { onConflict: "payment_reference", ignoreDuplicates: true })
      .select(paymentFields).maybeSingle();
    if (error?.code === "HG002") return paymentReview("This booking is under review. Use Get help.");
    if (error) throw error;
    if (created) return startLiveCheckout(admin, created, input);
  }

  const { data: saved, error: lookupError } = await admin.from("customer_job_payments")
    .select(paymentFields).eq("payment_reference", reference).maybeSingle();
  if (lookupError) throw lookupError;
  if (!saved) {
    return NextResponse.json({ paymentStatus: "ready", message: "Select Pay with Paystack to open checkout." });
  }
  const payment: SavedPayment = saved;
  if (
    payment.job_id !== input.jobId || payment.customer_id !== input.customerId
    || payment.handyman_id !== input.handymanId || payment.currency !== "ZAR"
    || payment.amount_zar !== input.amountZar
  ) return paymentReview();
  if (payment.status === "paid") return NextResponse.json({ alreadyPaid: true });
  if (["duplicate_paid", "refund_required"].includes(payment.status)) return paymentReview();

  let status: string;
  try {
    status = await liveBookingPaymentStatus(payment);
  } catch {
    return checkAgain("HGO couldn’t confirm the original payment with Paystack. Check again shortly or use Get help.", 502);
  }

  if (status === "success") {
    if (payment.status === "failed") {
      return paymentReview("Paystack confirmed the original payment. HGO needs to review it before completing the booking.");
    }
    const { data: recorded, error } = await admin.rpc("record_verified_customer_job_payment", {
      p_reference: reference, p_amount_zar: payment.amount_zar, p_currency: "ZAR"
    });
    if (error) return checkAgain("Paystack confirmed your payment. Check again to update the booking.", 502);
    return recorded === "paid"
      ? NextResponse.json({ alreadyPaid: true })
      : paymentReview("Paystack confirmed the original payment. HGO needs to review it before completing the booking.");
  }

  if (status === "failed" || status === "reversed") {
    return paymentReview("Paystack shows the original payment was unsuccessful or reversed. Use Get help on this booking.");
  }

  const { data: link, error: linkError } = await admin.from("live_booking_checkout_links")
    .select("authorization_url").eq("payment_id", payment.id).maybeSingle();
  if (linkError) throw linkError;
  const authorizationUrl = checkoutUrl(link?.authorization_url);
  if (authorizationUrl && ["abandoned", "ongoing", "pending"].includes(status)) {
    return input.checkOnly
      ? NextResponse.json({ paymentStatus: "resume", message: "Your original Paystack checkout is ready to resume." })
      : NextResponse.json({ authorizationUrl });
  }

  if (status !== "not_found" || link) {
    return checkAgain("Paystack hasn’t confirmed the original payment. You can reopen the original checkout tab or use Get help.");
  }
  if (input.checkOnly) {
    return NextResponse.json({ paymentStatus: "ready", message: "Paystack hasn’t registered this checkout yet. Select Pay with Paystack to continue." });
  }
  if (payment.status === "failed") {
    const { data: reopened, error } = await admin.from("customer_job_payments")
      .update({ status: "pending", updated_at: new Date().toISOString() })
      .eq("id", payment.id).eq("status", "failed").select("id").maybeSingle();
    if (error) throw error;
    if (!reopened) return checkAgain("The original checkout status changed. Check the payment status again.");
  } else if (payment.status !== "pending") {
    return paymentReview();
  }

  // Paystack reports that it has no transaction for this reference. Reuse
  // both the payment row and reference if the first initialization never arrived.
  return startLiveCheckout(admin, payment, input);
}
