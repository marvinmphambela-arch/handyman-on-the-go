"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import styles from "./marketing-preference.module.css";

export type MarketingPreference = { subscribed: boolean; canSubscribe: boolean };

export default function MarketingPreferenceForm({ initial }: { initial: MarketingPreference }) {
  const [preference, setPreference] = useState(initial);
  const [selected, setSelected] = useState(initial.subscribed);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || selected === preference.subscribed) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data, error: saveError } = await createClient().rpc("set_handyman_marketing_preference", { p_subscribed: selected });
      if (saveError || typeof data?.subscribed !== "boolean") {
        setError("Couldn’t save your marketing preference. Try again.");
        return;
      }
      setPreference(data);
      setSelected(data.subscribed);
      setNotice(data.subscribed ? "You’re subscribed to HGO marketing emails." : "You’re unsubscribed from HGO marketing emails.");
    } catch {
      setError("Couldn’t save your marketing preference. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="request-card">
    <h3>Marketing updates</h3>
    <form className="form-step" onSubmit={save}>
      <label className={`field-label ${styles.choice}`}>
        <input type="checkbox" checked={selected} disabled={busy || (!preference.canSubscribe && !selected)}
          onChange={event => { setSelected(event.target.checked); setNotice(""); }} />
        <span>Email me HGO promotions, referral offers and marketing material</span>
      </label>
      <p className="form-hint">Change your preference here or unsubscribe from any marketing email.</p>
      {!preference.canSubscribe && !preference.subscribed && <p className="form-hint">Confirm your email before subscribing.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success-note" role="status">{notice}</p>}
      <div className="button-row"><button type="submit" className="btn btn-outline-dark"
        disabled={busy || selected === preference.subscribed}>{busy ? "Saving…" : "Save marketing preference"}</button></div>
    </form>
  </section>;
}
