"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function CancelOpenRequestButton({ jobId, onCancelled }: {
  jobId: string;
  onCancelled?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState("");

  async function cancel() {
    if (busy || cancelled) return;
    if (!window.confirm("Cancel this request? The search will end and there is no cancellation fee before accepting an offer.")) return;

    setBusy(true);
    setError("");
    try {
      const { error } = await createClient().rpc("cancel_customer_open_request", { p_job_id: jobId });
      if (error) {
        setError(error.message);
      } else {
        setCancelled(true);
        onCancelled?.();
      }
      router.refresh();
    } catch {
      setError("We couldn’t confirm the cancellation. Check the request status in your account.");
    } finally {
      setBusy(false);
    }
  }

  if (cancelled) return <p role="status">Request cancelled. No cancellation fee applies.</p>;

  return <div>
    <button type="button" className="btn btn-outline-dark" onClick={() => void cancel()} disabled={busy}>
      {busy ? "Cancelling…" : "Cancel request"}
    </button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
