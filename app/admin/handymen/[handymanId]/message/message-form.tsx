"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import styles from "../../../communications.module.css";

export default function MessageHandymanForm({ handymanId, emailStatus }: {
  handymanId: string;
  emailStatus: "ready" | "unconfirmed" | "unavailable";
}) {
  const router = useRouter();
  const messageId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [emailCopy, setEmailCopy] = useState(false);
  const [queuedCase, setQueuedCase] = useState<string | null>(null);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const subject = String(values.get("subject") ?? "").trim();
    const body = String(values.get("body") ?? "").trim();
    if (subject.length < 3 || !body) {
      setError("Enter a subject and message.");
      return;
    }
    messageId.current ??= crypto.randomUUID();
    setError("");
    setBusy(true);
    try {
      const sendEmail = emailStatus === "ready" && emailCopy;
      const { data, error: sendError } = await createClient().rpc(sendEmail ? "admin_email_handyman" : "admin_message_handyman", {
        p_handyman_id: handymanId, p_subject: subject, p_body: body, p_message_id: messageId.current
      });
      if (sendError?.code === "22023") {
        setError(sendError.message);
        return;
      }
      if (sendError || typeof data !== "string") {
        setError("We couldn’t confirm the message. Try again to check the same conversation.");
        return;
      }
      if (sendEmail) setQueuedCase(data);
      else router.push(`/support?case=${encodeURIComponent(data)}`);
      router.refresh();
    } catch {
      setError("We couldn’t confirm the message. Try again to check the same conversation.");
    } finally {
      setBusy(false);
    }
  }

  if (queuedCase) return <section className="request-card">
    <h2>Message saved</h2>
    <p className="success-note" role="status">Email queued for the handyman’s confirmed address.</p>
    <div className="button-row">
      <Link href={`/support?case=${encodeURIComponent(queuedCase)}`} className="btn btn-outline-dark">View conversation</Link>
    </div>
  </section>;

  return <section className="request-card">
    <h2>New support conversation</h2>
    <form className="form-step" onSubmit={send}>
      <label className="field-label" htmlFor="handyman-message-subject">Subject</label>
      <input id="handyman-message-subject" name="subject" required minLength={3} maxLength={120} autoComplete="off" disabled={busy} />
      <label className="field-label" htmlFor="handyman-message-body">Message</label>
      <textarea id="handyman-message-body" name="body" required rows={6} maxLength={3000} disabled={busy} />
      <p className="form-hint">The handyman will get a notification and can reply in HGO Support.</p>
      {emailStatus === "ready" ? <label className={`choice-option ${styles.accountEmailOption}`}>
        <input type="checkbox" checked={emailCopy} onChange={event => setEmailCopy(event.target.checked)} disabled={busy} />
        <span>
          <strong>Also send by email</strong>
          <small>From HGO Accounts. Replies go to HGO Support.</small>
        </span>
      </label> : <p className="form-hint">{emailStatus === "unconfirmed"
        ? "Email copies are available once the handyman confirms their email address."
        : "Account email needs setup."}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row"><button type="submit" className="btn btn-orange" disabled={busy}>
        {busy ? "Sending…" : emailStatus === "ready" && emailCopy ? "Send message and email" : "Send message"}
      </button></div>
    </form>
  </section>;
}
