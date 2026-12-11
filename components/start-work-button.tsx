"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function StartWorkButton({ jobId, customer = false }: { jobId: string; customer?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const router = useRouter();

  async function startWork() {
    if (busy) return;
    const confirmed = window.confirm(customer ? "Confirm that the handyman is with you and work can start?" : "Confirm that you have arrived at the customer’s address?");
    if (!confirmed) return;
    setBusy(true);
    setMessage("");
    const supabase = createClient();
    const { error } = await supabase.rpc(customer ? "customer_confirm_booking_start" : "handyman_request_booking_start", { p_job_id: jobId });
    setBusy(false);
    if (error) {
      setMessage(error.message || "We couldn't update this booking.");
      return;
    }
    setSuccess(true);
    setMessage(customer ? "The booking is now in progress." : "Waiting for the customer to confirm your arrival.");
    router.refresh();
  }

  return <div className="accept-offer-action">
    <button type="button" className="btn btn-orange" onClick={startWork} disabled={busy || success}>
      {busy ? "Updating…" : customer ? "Confirm arrival & start job" : "I’ve arrived"}
    </button>
    {message && <p className={success ? "success-note" : "form-error"} role="status">{message}</p>}
  </div>;
}
