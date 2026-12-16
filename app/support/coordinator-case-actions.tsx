"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { requestConfirmationReminder } from "./request-confirmation-reminder";

export default function CoordinatorCaseActions({ caseId, escalated, canRemind }: {
  caseId: string;
  escalated: boolean;
  canRemind: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const router = useRouter();

  async function run(action: "escalate" | "remind") {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    try {
      if (action === "escalate") {
        const { error } = await createClient().rpc("coordinator_escalate_case", { p_case_id: caseId });
        setFeedback(error ? "Could not escalate this case." : "Case flagged for admin review.");
      } else {
        const result = await requestConfirmationReminder(caseId);
        setFeedback(result);
      }
      router.refresh();
    } catch {
      setFeedback("Could not complete the request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <div className="button-row">
      {!escalated && <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => run("escalate")}>Escalate to admin</button>}
      {canRemind && <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => run("remind")}>Send confirmation reminder</button>}
    </div>
    {feedback && <p className="form-hint" role="status">{feedback}</p>}
  </div>;
}
