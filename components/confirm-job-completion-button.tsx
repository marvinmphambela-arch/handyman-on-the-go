"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type PaymentMethod = "direct_eft" | "platform";
type CheckoutState = "ready" | "check" | "resume" | "retry" | "review";

export default function ConfirmJobCompletionButton({ jobId, paymentMethod }: { jobId: string; paymentMethod: PaymentMethod }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [checkoutState, setCheckoutState] = useState<CheckoutState>("ready");
  const [retryPaymentId, setRetryPaymentId] = useState<string>();
  const [verified, setVerified] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnedJobId = searchParams.get("job_id");
  const paymentReturn = returnedJobId === jobId ? searchParams.get("job_payment") : null;
  const paymentVerified = verified || paymentReturn === "verified";
  const callbackNeedsReview = ["duplicate", "refund_required"].includes(paymentReturn || "");
  const paymentNeedsReview = checkoutState === "review" || callbackNeedsReview;
  const checking = checkoutState === "check";

  async function finishCompletion(method: PaymentMethod) {
    if (busy || paymentNeedsReview) return;
    const confirmed = window.confirm(method === "direct_eft"
      ? "Confirm that the work is complete and you’ve paid the handyman directly?"
      : "Your payment has been verified. Confirm that the work is complete?");
    if (!confirmed) return;

    setBusy(true);
    setError("");
    setMessage("");

    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc("customer_confirm_job_completion", {
      p_job_id: jobId,
      p_payment_method: method
    });

    if (rpcError) {
      setBusy(false);
      setError(rpcError.message || "We couldn't confirm completion. Please try again.");
      return;
    }

    if (method === "platform") {
      const referralRequest = new AbortController();
      const timeout = setTimeout(() => referralRequest.abort(), 2500);
      try {
        await supabase.rpc("credit_referral_after_job", { p_job_id: jobId }).abortSignal(referralRequest.signal);
      } catch {
        // Eligible credits are checked again when the referrer opens their dashboard.
      } finally {
        clearTimeout(timeout);
      }
    }

    setBusy(false);
    router.replace(`/account/rating/${jobId}`);
  }

  async function handleAction() {
    if (busy || paymentNeedsReview) return;
    if (paymentMethod === "direct_eft") {
      await finishCompletion("direct_eft");
      return;
    }

    if (paymentVerified) {
      await finishCompletion("platform");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/paystack/job-payment/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, checkOnly: checking, retryPaymentId })
      });
      const result = await response.json();
      const state = result.paymentStatus;
      if (state === "ready" || state === "check" || state === "resume" || state === "retry" || state === "review") {
        setCheckoutState(state);
        setRetryPaymentId(state === "retry" && typeof result.retryPaymentId === "string" ? result.retryPaymentId : undefined);
      }
      if (!response.ok) {
        setError(result.error || "We couldn't start the Paystack payment. Please try again.");
        return;
      }
      if (result.alreadyPaid) {
        setVerified(true);
        if (!checking) await finishCompletion("platform");
        return;
      }
      if (typeof result.message === "string") {
        setMessage(result.message);
        return;
      }
      if (typeof result.authorizationUrl !== "string") {
        throw new Error("Paystack did not return a checkout link.");
      }
      window.location.assign(result.authorizationUrl);
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : "We couldn't start the Paystack payment.");
    } finally {
      setBusy(false);
    }
  }

  let actionLabel = "Confirm job completed";
  if (paymentNeedsReview) actionLabel = "Payment needs review";
  else if (paymentMethod === "platform" && !paymentVerified) {
    actionLabel = checking ? "Check payment status"
      : checkoutState === "resume" ? "Resume Paystack checkout"
      : checkoutState === "retry" ? "Try Paystack again" : "Pay with Paystack";
  }
  if (busy) actionLabel = checking ? "Checking payment…"
    : paymentMethod === "platform" && !paymentVerified ? "Connecting to Paystack…" : "Confirming…";

  return (
    <section className="request-card">
      <div className="eyebrow">CONFIRM COMPLETION</div>
      <h3>Has the work been completed and paid for?</h3>
      <p className="form-hint">
        Confirm after the handyman has finished the work. For platform payments, pay the agreed amount through Paystack first.
      </p>
      <div className={`payment-method-badge ${paymentMethod === "platform" ? "payment-method-platform" : "payment-method-direct"}`}>
        <span className="payment-method-icon" aria-hidden="true">{paymentMethod === "platform" ? "💳" : "🤝"}</span>
        <span>{paymentMethod === "platform" ? "Platform Payment" : "Direct payment"}</span>
      </div>
      <p className="choice-help">This payment method was selected when you posted the job and cannot be changed.</p>
      {paymentMethod === "platform" && paymentVerified && (
        <p className="success-note" role="status">
          Paystack has verified your payment. Please confirm that the work is complete to finish this job.
        </p>
      )}
      {callbackNeedsReview && (
        <p className="form-error" role="alert">
          Paystack received this payment, but it could not be applied to the job. Please contact support so the payment can be reviewed for a refund. Do not submit another payment or switch payment methods until support has reviewed it.
        </p>
      )}
      {paymentMethod === "platform" && ["failed", "error"].includes(paymentReturn || "") && (
        <p className="privacy-note" role="status">
          We could not verify that payment. You can safely try again; an unsuccessful attempt will not complete the job.
        </p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="privacy-note" role="status">{message}</p>}
      <div className="button-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-orange" onClick={handleAction} disabled={busy || paymentNeedsReview}>
          {actionLabel}
        </button>
      </div>
    </section>
  );
}
