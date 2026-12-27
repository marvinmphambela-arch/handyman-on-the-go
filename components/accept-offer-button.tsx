"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function AcceptOfferButton({ offerId, disabled = false, amountZar }: { offerId: string; disabled?: boolean; amountZar?: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();

  async function acceptOffer() {
    if (busy || disabled) return;
    const price = amountZar == null ? "" : ` for R${amountZar.toLocaleString("en-ZA")}`;
    const confirmed = window.confirm(`Accept this handyman's offer${price}? Other offers for this job will be declined.`);
    if (!confirmed) return;

    setBusy(true);
    setMessage("");
    const supabase = createClient();
    const { error } = amountZar == null
      ? await supabase.rpc("accept_handyman_offer", { p_offer_id: offerId })
      : await supabase.rpc("accept_handyman_offer_at_price", { p_offer_id: offerId, p_expected_amount_zar: amountZar });
    setBusy(false);

    if (error) {
      setMessage(error.message || "We couldn't accept this offer. Please try again.");
      return;
    }

    setMessage("Offer accepted. Your booking is confirmed.");
    router.refresh();
  }

  return <div className="accept-offer-action">
    <button type="button" className="btn btn-orange" onClick={acceptOffer} disabled={busy || disabled}>
      {busy ? "Accepting..." : disabled ? "Offer unavailable" : "Accept this offer"}
    </button>
    {message && <p className={message.startsWith("Offer accepted") ? "success-note" : "form-error"} role="status">{message}</p>}
  </div>;
}
