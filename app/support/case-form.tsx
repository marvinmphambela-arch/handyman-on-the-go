"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function CaseForm({ jobId, payoutId, caseId, admin }: {
  jobId?: string;
  payoutId?: string;
  caseId?: string;
  admin: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const body = String(values.get("body") ?? "").trim();
    const resolve = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "resolve";
    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      if (caseId) {
        const { error: replyError } = await supabase.rpc("reply_to_support_case", {
          p_case_id: caseId, p_body: body, p_resolve: resolve
        });
        if (replyError) throw replyError;
        form.reset();
        router.refresh();
      } else {
        const { data, error: createError } = await supabase.rpc("create_support_case", {
          p_category: String(values.get("category")),
          p_subject: String(values.get("subject") ?? "").trim(),
          p_body: body,
          p_job_id: jobId ?? null,
          p_payout_id: payoutId ?? null
        });
        if (createError || typeof data !== "string") throw createError ?? new Error("Case reference unavailable");
        router.push(`/support?case=${encodeURIComponent(data)}`);
        router.refresh();
      }
    } catch {
      setError("We couldn’t save your message. Check that the details are complete and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="form-step">
    {!caseId && <>
      <label className="field-label" htmlFor="support-category">What do you need help with?</label>
      <select id="support-category" name="category" className="choice-select" defaultValue={payoutId ? "payout" : jobId ? "booking" : "other"}>
        <option value="booking">Booking</option>
        <option value="payment">Payment</option>
        <option value="payout">Payout</option>
        <option value="account">Account or verification</option>
        <option value="other">Something else</option>
      </select>
      <label className="field-label" htmlFor="support-subject">Subject</label>
      <input id="support-subject" name="subject" required minLength={3} maxLength={120} />
    </>}
    <label className="field-label" htmlFor="support-message">{caseId ? "Reply" : "Tell us what happened"}</label>
    <textarea id="support-message" name="body" required maxLength={3000} rows={5} />
    <p className="form-hint">Keep passwords, banking details and one-time codes private.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="button-row">
      <button type="submit" className="btn btn-orange" disabled={busy}>{busy ? "Saving…" : caseId ? "Send reply" : "Open support case"}</button>
      {admin && caseId && <button type="submit" value="resolve" className="btn btn-outline-dark" disabled={busy}>Reply and resolve</button>}
    </div>
  </form>;
}
