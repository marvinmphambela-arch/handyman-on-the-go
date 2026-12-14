"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function AdminMfaForm({ factors, destination }: {
  factors: { id: string; name?: string }[];
  destination: string;
}) {
  const [factorId, setFactorId] = useState(factors[0]?.id ?? "");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function enroll() {
    setBusy(true);
    setError("");
    try {
      const supabase = createClient();
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: "totp" });
      if (enrollError) throw enrollError;
      setFactorId(data.id);
      setSecret(data.totp.secret);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not set up the authenticator.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = createClient();
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (verifyError) throw verifyError;
      window.location.assign(destination);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not verify the code.");
      setBusy(false);
    }
  }

  return <form className="request-card form-step" onSubmit={verify}>
    <h1>Verify your admin sign-in</h1>
    {!factorId && <button type="button" className="btn btn-orange" disabled={busy} onClick={enroll}>Set up authenticator</button>}
    {secret && <p>In your authenticator app, add a time-based account using this setup key, then enter the six-digit code. <code>{secret}</code></p>}
    {factors.length > 1 && <label>Authenticator<select value={factorId} onChange={event => setFactorId(event.target.value)}>
      {factors.map(({ id, name }, index) => <option key={id} value={id}>{name || `Authenticator ${index + 1}`}</option>)}
    </select></label>}
    {factorId && <>
      <label htmlFor="admin-code">Authenticator code</label>
      <input id="admin-code" value={code} onChange={event => setCode(event.target.value)}
        inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
      <button type="submit" disabled={busy} className="btn btn-orange">Verify and continue</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
