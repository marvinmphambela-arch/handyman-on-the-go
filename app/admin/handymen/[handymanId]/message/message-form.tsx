"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function MessageHandymanForm({ handymanId }: { handymanId: string }) {
  const router = useRouter();
  const messageId = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      const { data, error: sendError } = await createClient().rpc("admin_message_handyman", {
        p_handyman_id: handymanId, p_subject: subject, p_body: body, p_message_id: messageId.current
      });
      if (sendError || typeof data !== "string") {
        setError("We couldn’t confirm the message. Try again to check the same conversation.");
        return;
      }
      router.push(`/support?case=${encodeURIComponent(data)}`);
      router.refresh();
    } catch {
      setError("We couldn’t confirm the message. Try again to check the same conversation.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="request-card">
    <h2>New support conversation</h2>
    <form className="form-step" onSubmit={send}>
      <label className="field-label" htmlFor="handyman-message-subject">Subject</label>
      <input id="handyman-message-subject" name="subject" required minLength={3} maxLength={120} autoComplete="off" disabled={busy} />
      <label className="field-label" htmlFor="handyman-message-body">Message</label>
      <textarea id="handyman-message-body" name="body" required rows={6} maxLength={3000} disabled={busy} />
      <p className="form-hint">The handyman will get a notification and can reply in HGO Support.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row"><button type="submit" className="btn btn-orange" disabled={busy}>
        {busy ? "Sending…" : "Send message"}
      </button></div>
    </form>
  </section>;
}
