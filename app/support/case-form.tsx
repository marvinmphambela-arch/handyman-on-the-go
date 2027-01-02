"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { supportScreenshotAccept, supportScreenshotBucket, supportScreenshotFormat, supportScreenshotMaxBytes } from "@/lib/support-screenshot";
import styles from "./support.module.css";

const safetyReasons = [
  "Threats, intimidation or violence",
  "Harassment, discrimination or inappropriate behaviour",
  "Unsafe site or working conditions",
  "Unsecured or aggressive animal",
  "Unsafe access or surroundings",
  "Unexpected person at the property",
  "Asked to do unsafe work",
  "I feel unsafe or uncomfortable",
  "Other safety concern",
];

export default function CaseForm({ jobId, payoutId, caseId, admin, coordinator = false, safetyJobId, activeSafetyReview, closedSafetyReview, canAttachScreenshot = false, reportChat = false }: {
  jobId?: string;
  payoutId?: string;
  caseId?: string;
  admin: boolean;
  coordinator?: boolean;
  safetyJobId?: string;
  activeSafetyReview?: boolean;
  closedSafetyReview?: boolean;
  canAttachScreenshot?: boolean;
  reportChat?: boolean;
}) {
  const router = useRouter();
  const screenshotInput = useRef<HTMLInputElement>(null);
  const [screenshot, setScreenshot] = useState<{ file: File; uploadId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const body = String(values.get("body") ?? "").trim();
    const subject = reportChat ? "Booking chat report" : String(values.get("subject") ?? "").trim();
    const reason = String(values.get("safetyReason") ?? "");
    if (safetyJobId && !safetyReasons.includes(reason)) {
      setError("Choose a safety reason before sending your report.");
      return;
    }
    const safetyReport = ["Reason: " + reason, body ? "Details: " + body : ""].filter(Boolean).join("\n\n");
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    if (action === "cancel-booking" && !window.confirm("Cancel this booking without recording travel compensation?")) return;
    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const storage = supabase.storage.from(supportScreenshotBucket);
      let screenshotPath: string | undefined;
      if (canAttachScreenshot && screenshot) {
        if (!body || (!caseId && subject.length < 3)) {
          setError("Enter a message and any required case details before attaching the screenshot.");
          return;
        }
        if (screenshot.file.size > supportScreenshotMaxBytes) {
          setError("Choose a screenshot of 5 MB or less.");
          return;
        }
        const format = await supportScreenshotFormat(screenshot.file);
        if (!format) {
          setError("Choose a PNG, JPG or WebP screenshot.");
          return;
        }
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          setError("Sign in again to attach your screenshot.");
          return;
        }
        screenshotPath = `${user.id}/${screenshot.uploadId}.${format.extension}`;
        const image = screenshot.file.slice(0, screenshot.file.size, format.contentType);
        const { error: uploadError } = await storage.upload(screenshotPath, image, {
          contentType: format.contentType,
          cacheControl: "0",
          upsert: false
        });
        // Retrying this selection reuses the immutable upload.
        if (uploadError && uploadError.status !== 409 && uploadError.statusCode !== "409") {
          setError("We couldn’t upload the screenshot. Try again or remove it to send your message.");
          return;
        }
      }

      const attachment = screenshotPath ? { p_screenshot_path: screenshotPath } : {};
      let saveError: { code: string } | null;
      let openedCase: string | undefined;
      if (caseId) {
        const { error: replyError } = action === "cancel-booking"
          ? await supabase.rpc("cancel_booking_after_safety_review", { p_case_id: caseId, p_body: body })
          : coordinator ? await supabase.rpc("coordinator_reply_to_case", { p_case_id: caseId, p_body: body })
          : await supabase.rpc("reply_to_support_case", {
            p_case_id: caseId, p_body: body, p_resolve: action === "resolve", ...attachment
          });
        saveError = replyError;
      } else {
        const { data, error: createError } = safetyJobId
          ? await supabase.rpc("report_booking_safety_concern", { p_job_id: safetyJobId, p_body: safetyReport })
          : await supabase.rpc("create_support_case", {
            p_category: reportChat ? "booking" : String(values.get("category")),
            p_subject: subject,
            p_body: body,
            p_job_id: jobId ?? null,
            p_payout_id: payoutId ?? null,
            ...attachment
          });
        saveError = createError;
        if (typeof data === "string") openedCase = data;
      }
      if (saveError) {
        if (screenshotPath && ["42501", "P0001", "PGRST202"].includes(saveError.code)) {
          await storage.remove([screenshotPath]);
        }
        throw saveError;
      }
      if (!caseId && !openedCase) throw new Error("Case reference unavailable");
      if (openedCase) router.push(`/support?case=${encodeURIComponent(openedCase)}`);
      else {
        form.reset();
        setScreenshot(null);
      }
      router.refresh();
    } catch (failure) {
      if (safetyJobId && (failure as { code?: string } | null)?.code === "HG002") {
        setError("This booking is already under review. Open Get help to contact HGO support.");
      } else {
        setError("We couldn’t save your message. Check that the details are complete and try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="form-step">
    {!caseId && !safetyJobId && !reportChat && <>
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
    {safetyJobId && <>
      <label className="field-label" htmlFor="support-safety-reason">What happened?</label>
      <select id="support-safety-reason" name="safetyReason" className="choice-select" defaultValue="" required>
        <option value="" disabled>Choose a reason</option>
        {safetyReasons.map(reason => <option key={reason} value={reason}>{reason}</option>)}
      </select>
    </>}
    <label className="field-label" htmlFor="support-message">{caseId ? "Reply" : safetyJobId ? "Add details (optional)" : "Tell us what happened"}</label>
    <textarea id="support-message" name="body" required={!safetyJobId} maxLength={safetyJobId ? 2900 : 3000} rows={5} />
    {canAttachScreenshot && <div className={styles.screenshotField}>
      <label className="field-label" htmlFor="support-screenshot">Screenshot (optional)</label>
      <input id="support-screenshot" type="file" ref={screenshotInput} accept={supportScreenshotAccept}
        aria-describedby="support-screenshot-hint" disabled={busy} onChange={(event) => {
          const file = event.target.files?.[0];
          setScreenshot(file ? { file, uploadId: crypto.randomUUID() } : null);
          setError("");
        }} />
      <p className="form-hint" id="support-screenshot-hint">Attach a PNG, JPG or WebP image up to 5 MB.</p>
      {screenshot && <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => {
        if (screenshotInput.current) screenshotInput.current.value = "";
        setScreenshot(null);
        setError("");
      }}>Remove screenshot</button>}
    </div>}
    <p className="form-hint">Keep passwords, banking details and one-time codes private.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {admin && activeSafetyReview && <p className="form-hint">Sending a reply keeps the booking paused. When the review is complete, you can resume the booking or cancel it without recording travel compensation. Handle any existing payment through the normal refund process.</p>}
    <div className="button-row">
      <button type="submit" className="btn btn-orange" disabled={busy}>{busy ? "Saving…" : caseId ? "Send reply" : safetyJobId ? "Send safety report" : reportChat ? "Send chat report" : "Open support case"}</button>
      {admin && caseId && !closedSafetyReview && <button type="submit" value="resolve" className="btn btn-outline-dark" disabled={busy}>{activeSafetyReview ? "Reply and resume booking" : "Reply and resolve"}</button>}
      {admin && activeSafetyReview && <button type="submit" value="cancel-booking" className="btn btn-outline-dark" disabled={busy}>Reply and cancel booking</button>}
    </div>
  </form>;
}
