"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function CustomerCounterOffer({ offerId, offerAmount, currentCounter }: {
  offerId: string;
  offerAmount: number;
  currentCounter?: number;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1 || value > 2147483647) {
      setError("Enter a positive whole-rand amount.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const { error: saveError } = await createClient().rpc("counter_handyman_offer", {
        p_offer_id: offerId,
        p_expected_amount_zar: offerAmount,
        p_counter_amount_zar: value,
      });
      if (saveError) setError(saveError.message);
      else {
        setAmount("");
        router.refresh();
      }
    } catch {
      setError("We couldn't confirm that your counteroffer was sent. Refresh to check.");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    {currentCounter != null && <p role="status">Your counteroffer is R{currentCounter.toLocaleString("en-ZA")}. Waiting for the handyman's response.</p>}
    <details>
      <summary>{currentCounter != null ? "Update your counteroffer" : "Counter this offer"}</summary>
      <form className="offer-form" onSubmit={submit}>
        <label className="field-label" htmlFor={`counter-${offerId}`}>Your counteroffer (R)</label>
        <input id={`counter-${offerId}`} type="number" min="1" max="2147483647" step="1" required
          value={amount} onChange={event => setAmount(event.target.value)} />
        <p className="form-hint">The handyman can quote at this price or send a different quote for you to review.</p>
        <button className="btn btn-orange" type="submit" disabled={busy}>{busy ? "Sending…" : "Send counteroffer"}</button>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </details>
  </div>;
}
