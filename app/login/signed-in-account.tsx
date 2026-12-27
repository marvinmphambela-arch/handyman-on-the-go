"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function SignedInAccount({ email, destination }: { email?: string; destination: string }) {
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");

  async function switchAccount() {
    setSwitching(true);
    setError("");
    try {
      const { error: signOutError } = await createClient().auth.signOut({ scope: "local" });
      if (signOutError) throw signOutError;
      window.location.reload();
    } catch {
      setError("We couldn’t switch accounts. Please try again.");
      setSwitching(false);
    }
  }

  return (
    <main className="request-page">
      <header className="request-nav">
        <div className="container request-nav-inner">
          <Link href="/" className="back-link">Back to home</Link>
        </div>
      </header>
      <div className="container request-shell">
        <div className="request-heading">
          <h1>You’re already signed in</h1>
          {email && <p>{email}</p>}
        </div>
        <section className="request-card">
          <div className="form-actions">
            {switching ? (
              <span className="btn btn-orange" aria-disabled="true">Continue</span>
            ) : (
              <Link className="btn btn-orange" href={destination} replace>Continue</Link>
            )}
            <button type="button" className="btn btn-outline-dark" disabled={switching} onClick={switchAccount}>
              {switching ? "Signing out…" : "Use another account"}
            </button>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </section>
      </div>
    </main>
  );
}
