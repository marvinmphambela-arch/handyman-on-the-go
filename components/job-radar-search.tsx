"use client";

import Link from "next/link";
import JobRadarVisual from "./job-radar-visual";

type Props = {
  verificationStatus: string;
  available: boolean;
  hasWorkProfile: boolean;
  opportunitiesCount: number;
};

export default function JobRadarSearch({ verificationStatus, available, hasWorkProfile, opportunitiesCount }: Props) {
  const approved = verificationStatus === "approved";
  const hasOpportunities = opportunitiesCount > 0;

  if (verificationStatus === "pending") {
    return <section className="request-card">
      <h2>{hasWorkProfile ? "Ready to take work?" : "Set up your work profile"}</h2>
      <p>{hasWorkProfile ? "Verify your identity to receive matching job requests and send offers."
        : "Add your services and the areas you cover. You can do this before uploading any ID."}</p>
      {hasWorkProfile
        ? <Link className="btn btn-orange" href="/handyman/verification">Verify to start taking work</Link>
        : <Link className="btn btn-orange" href="/handyman?section=profile#my-profile">Set up profile</Link>}
    </section>;
  }

  if (!approved) {
    const heading = verificationStatus === "under_review" ? "Your verification is under review"
      : verificationStatus === "rejected" ? "Your application was not approved"
      : verificationStatus === "suspended" ? "Your account is suspended"
      : "Verification is pending";
    const message = verificationStatus === "under_review" ? "You can keep editing your profile while you wait."
      : verificationStatus === "rejected" ? "You cannot receive job requests or submit offers. Please contact support."
      : verificationStatus === "suspended" ? "Your access to job requests and offers is currently paused. Please contact support."
      : "Your account is waiting for verification. You cannot receive job requests or submit offers until an administrator approves your account.";
    return <section className="request-card" aria-live="polite"><div className="eyebrow">VERIFICATION STATUS</div><h2>{heading}</h2><p>{message}</p><Link className="btn btn-outline-dark" href={verificationStatus === "under_review" ? "/handyman/verification" : "/support"}>{verificationStatus === "under_review" ? "View verification status" : "Get help"}</Link></section>;
  }

  if (!available) {
    return <section className="request-card" aria-live="polite"><div className="eyebrow">YOUR AVAILABILITY</div><h2>Your profile is active</h2><p>You’re currently marked unavailable, so we’re not searching for new opportunities. Switch on your availability in your profile when you’re ready.</p></section>;
  }

  return <section className={`job-radar-card ${hasOpportunities ? "has-opportunities" : "is-searching"}`} aria-live="polite">
    <div className="job-radar-copy">
      <div className="eyebrow">{hasOpportunities ? "OPPORTUNITY FOUND" : "YOUR PROFILE IS ACTIVE"}</div>
      <h2>{hasOpportunities ? `You have ${opportunitiesCount} open ${opportunitiesCount === 1 ? "opportunity" : "opportunities"}` : "Looking for your next opportunity…"}</h2>
      <p>{hasOpportunities ? "The search is paused while you review the available work below." : "We’re keeping an eye out for new work. You’ll see an opportunity here as soon as one becomes available."}</p>
      {hasOpportunities && <a className="btn btn-orange job-radar-action" href="#new-jobs">View available work</a>}
    </div>
    <JobRadarVisual showDots />
  </section>;
}
