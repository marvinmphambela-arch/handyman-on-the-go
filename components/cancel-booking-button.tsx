"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const cancellationReasons = [
  "I no longer need the service",
  "I am unhappy with the handyman's behaviour",
  "I am unhappy with the quality of work",
  "I do not feel safe or comfortable",
  "The handyman is late or has not arrived",
  "The price or scope has changed",
  "Other reason"
];

export default function CancelBookingButton({ jobId, inProgress = false }: { jobId: string; inProgress?: boolean }) {
  const [step, setStep] = useState<"closed" | "reason" | "review" | "done">("closed");
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const [fee, setFee] = useState<number | null>(null);
  const outcome = inProgress
    ? "No automatic travel compensation applies after work starts. Any compensation is reviewed separately."
    : fee && fee > 0
      ? `R${fee} in travel compensation will be recorded. Payment collection is handled separately.`
      : "No travel compensation applies at the moment. It can apply five minutes after the handyman marks themselves as on the way.";

  async function reviewCancellation() {
    if (busy || !reason) return;
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await createClient().rpc("preview_customer_booking_cancellation", { p_job_id: jobId });
      if (error || typeof data !== "number") {
        setMessage(error?.message || "We couldn’t check the travel compensation. Please try again.");
        return;
      }
      setFee(data);
      setStep("review");
    } catch {
      setMessage("We couldn’t check the travel compensation. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelBooking() {
    if (busy || step !== "review" || !reason || fee === null) return;
    setBusy(true);
    setMessage("");

    try {
      const recordedReason = details.trim() ? reason + " — " + details.trim() : reason;
      const supabase = createClient();
      const { data, error } = await supabase.rpc("cancel_customer_booking", {
        p_job_id: jobId,
        p_reason: recordedReason,
        p_expected_fee: fee
      });
      if (error) {
        if (error.code === "HG001") {
          setFee(null);
          setStep("reason");
        }
        setMessage(error.message || "We couldn’t cancel this booking. Please try again.");
        return;
      }

      const recordedFee = Number(data ?? 0);
      setMessage(inProgress
        ? "Your booking has been cancelled. Any compensation will be reviewed separately."
        : recordedFee > 0
          ? `Your booking has been cancelled. R${recordedFee} travel compensation has been recorded for the handyman. Payment collection is handled separately.`
          : "Your booking has been cancelled.");
      setStep("done");
      router.refresh();
    } catch {
      setMessage("We couldn’t confirm the cancellation. Refresh the booking to check its status before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="accept-offer-action">
    {step === "closed" && <button type="button" className="btn btn-outline-dark"
      onClick={() => setStep("reason")}>Cancel booking</button>}

    {step === "reason" && <>
      <h3>Why are you cancelling?</h3>
      <label className="form-label" htmlFor={`cancel-reason-${jobId}`}>Cancellation reason</label>
      <select id={`cancel-reason-${jobId}`} className="form-input choice-select" value={reason}
        onChange={event => setReason(event.target.value)}>
        <option value="">Choose a reason</option>
        {cancellationReasons.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
      <label className="form-label" htmlFor={`cancel-details-${jobId}`}>Anything else? (optional)</label>
      <textarea id={`cancel-details-${jobId}`} className="form-input" rows={2} maxLength={800}
        value={details} onChange={event => setDetails(event.target.value)} />
      <div className="form-actions">
        <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => {
          setReason("");
          setDetails("");
          setStep("closed");
        }}>Keep booking</button>
        <button type="button" className="btn btn-outline-dark" disabled={!reason || busy}
          onClick={reviewCancellation}>{busy ? "Checking…" : "Review cancellation"}</button>
      </div>
    </>}

    {step === "review" && <>
      <h3>Confirm cancellation</h3>
      <p>{reason}</p>
      {details.trim() && <p>{details.trim()}</p>}
      <p className="privacy-note">{outcome}</p>
      <div className="form-actions">
        <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => {
          setMessage("");
          setStep("reason");
        }}>Back</button>
        <button type="button" className="btn btn-outline-dark" onClick={cancelBooking} disabled={busy}>
          {busy ? "Cancelling…" : "Confirm cancellation"}
        </button>
      </div>
    </>}

    {message && <p className={step === "done" ? "success-note" : "form-error"} role="status">{message}</p>}
  </div>;
}
