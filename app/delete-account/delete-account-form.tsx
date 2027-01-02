"use client";

import { useActionState } from "react";
import { requestAccountDeletion } from "./actions";

export default function DeleteAccountForm() {
  const [error, action, pending] = useActionState(requestAccountDeletion, "");

  return <form action={action} className="form-step">
    <label className="choice-option">
      <input type="checkbox" name="confirm" required disabled={pending} />
      <span>I want HGO to permanently delete my account and associated personal data.</span>
    </label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="button-row">
      <button type="submit" className="btn btn-safety" disabled={pending}>
        {pending ? "Submitting…" : "Request account deletion"}
      </button>
    </div>
  </form>;
}
