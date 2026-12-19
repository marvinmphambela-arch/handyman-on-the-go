"use client";

import { useState } from "react";
import { getHandymanProfileDetails } from "./get-handyman-profile-details";

type ProfileDetails = NonNullable<Awaited<ReturnType<typeof getHandymanProfileDetails>>>;

export default function HandymanProfileDetails({ accountId }: { accountId: string }) {
  const [details, setDetails] = useState<ProfileDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    if (loading) return;
    setDetails(null);
    setLoading(true);
    setError(false);
    try {
      const result = await getHandymanProfileDetails(accountId);
      setDetails(result);
      setError(!result);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return <details style={{ marginTop: 12 }} onToggle={event => {
    if (event.currentTarget.open) void load();
  }}>
    <summary>View profile details</summary>
    {loading && <p className="form-hint" role="status">Loading profile details…</p>}
    {error && <p className="form-error" role="alert">Profile details unavailable. Close and reopen to retry.</p>}
    {details && <dl>
      <dt><strong>Email address</strong></dt>
      <dd>{details.email ? <a href={`mailto:${encodeURIComponent(details.email)}`}>{details.email}</a>
        : details.emailUnavailable ? "Unavailable" : "Not set"}</dd>
      <dt><strong>Access Wallet credits</strong></dt>
      <dd>{details.accessWalletBalance === null ? "Unavailable"
        : `R${details.accessWalletBalance.toLocaleString("en-ZA")}`}</dd>
      <dt><strong>Service areas</strong></dt>
      <dd>{details.areas.length ? details.areas.join(", ") : "Not set"}</dd>
      <dt><strong>Services offered</strong></dt>
      <dd>{details.services.length ? details.services.join(", ") : "Not set"}</dd>
    </dl>}
  </details>;
}
