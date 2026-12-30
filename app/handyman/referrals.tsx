"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import styles from "./referrals.module.css";

const statusLabels = {
  signed_up: "Signed up",
  verified: "Verified · waiting for a paid booking",
  qualified: "Qualified · waiting for credit",
  credited: "R50 credited",
};

const programmeStatus = {
  not_started: "The referral pilot is awaiting launch.",
  open: "Referral rewards are available while the pilot has budget.",
  paused: "Referral credits are paused. You can still share your link and track sign-ups.",
};

const signupDate = new Intl.DateTimeFormat("en-ZA", {
  dateStyle: "medium",
  timeZone: "Africa/Johannesburg",
});

export type ReferralDashboard = {
  code: string | null;
  state: keyof typeof programmeStatus;
  joined_count: number;
  credited_count: number;
  activity: { joined_at: string; status: keyof typeof statusLabels }[];
};

export default function HandymanReferrals({ dashboard }: { dashboard: ReferralDashboard }) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");

  const signupLink = dashboard.code && dashboard.state !== "not_started"
    ? `https://handymanonthego.co.za/signup?${new URLSearchParams({ role: "handyman", ref: dashboard.code })}`
    : null;

  async function join() {
    setJoining(true);
    setError("");
    try {
      const { error: joinError } = await createClient().rpc("join_handyman_referrals");
      if (joinError) throw joinError;
      router.refresh();
    } catch {
      setError("We couldn’t create your referral link. Please try again.");
    } finally {
      setJoining(false);
    }
  }

  async function copy() {
    if (!signupLink) return;
    try {
      await navigator.clipboard.writeText(signupLink);
      setCopyStatus("Link copied.");
    } catch {
      setCopyStatus("Select and copy the link above.");
    }
  }

  return (
    <section className={`request-card ${styles.card}`} aria-labelledby="referral-heading">
      <h3 id="referral-heading">Refer a handyman</h3>
      <p>Invite a handyman who’s new to HGO. Earn R50 in Access Wallet credit for service fees once they’re verified and complete their first booking paid through HGO.</p>
      <p className={styles.state}>{programmeStatus[dashboard.state]}</p>
      {!dashboard.code && (
        <div className="button-row">
          <button type="button" className="btn btn-orange" disabled={joining} onClick={join}>
            {joining ? "Joining…" : "Join the referral programme"}
          </button>
        </div>
      )}
      {signupLink && (
        <div className={styles.share}>
          <label htmlFor="handyman-referral-link">Your referral link</label>
          <div className={styles.linkControls}>
            <input id="handyman-referral-link" value={signupLink} readOnly onFocus={event => event.currentTarget.select()} />
            <button type="button" className="btn btn-orange" onClick={copy}>Copy link</button>
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </div>
      )}
      {dashboard.code && dashboard.state === "not_started" && <p>Your link will appear here when the pilot opens.</p>}
      {dashboard.code && dashboard.state !== "not_started" && (
        <dl className={styles.totals}>
          <div><dt>Handymen signed up</dt><dd>{dashboard.joined_count}</dd></div>
          <div><dt>Credit earned</dt><dd>R{dashboard.credited_count * 50}</dd></div>
        </dl>
      )}
      {dashboard.activity.length > 0 && (
        <div>
          <h4>Recent referrals</h4>
          <ul className={styles.activity}>
            {dashboard.activity.map((entry, index) => (
              <li key={`${entry.joined_at}-${index}`}>
                <time dateTime={entry.joined_at}>{signupDate.format(new Date(entry.joined_at))}</time>
                <strong>{statusLabels[entry.status]}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
