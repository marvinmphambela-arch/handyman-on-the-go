"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Proposal = {
  service_category_id: string;
  service_name: string;
  city_key: string;
  urgency: string;
  low_zar: number;
  high_zar: number;
  job_count: number;
  approved_low_zar: number | null;
  approved_high_zar: number | null;
};

async function loadProposals() {
  return createClient().rpc("admin_list_fairprice_labour_proposals");
}

function range(low: number, high: number) {
  const money = (value: number) => `R${value.toLocaleString("en-ZA")}`;
  return low === high ? money(low) : `${money(low)}–${money(high)}`;
}

export default function FairPriceProposals() {
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void loadProposals().then(({ data, error }) => {
      if (!active) return;
      if (error) setError("The suggested ranges could not be loaded.");
      else setProposals((data ?? []) as Proposal[]);
    });
    return () => { active = false; };
  }, []);

  async function approve(proposal: Proposal) {
    const suggested = range(proposal.low_zar, proposal.high_zar);
    if (!window.confirm(`Publish ${suggested} per job for ${proposal.service_name} in ${proposal.city_key} (${proposal.urgency})?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error: approvalError } = await createClient().rpc("admin_approve_fairprice_labour_range", {
        p_service: proposal.service_category_id, p_city: proposal.city_key, p_urgency: proposal.urgency,
        p_low: proposal.low_zar, p_high: proposal.high_zar, p_count: proposal.job_count
      });
      if (approvalError) setError(approvalError.message);
      else setNotice("Labour guidance published.");
      const { data, error: refreshError } = await loadProposals();
      if (!refreshError) setProposals((data ?? []) as Proposal[]);
    } finally {
      setBusy(false);
    }
  }

  return <section aria-labelledby="fairprice-proposals">
    <h3 id="fairprice-proposals">Suggested labour ranges</h3>
    <p>Suggestions use completed, verified platform payments from the last 180 days. Each service, city and urgency needs at least 10 jobs from five customers and three handymen.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="success-note" role="status">{notice}</p>}
    {!error && proposals === null && <p className="form-hint">Loading suggested ranges…</p>}
    {proposals?.length === 0 && <p className="form-hint">No new ranges to review.</p>}
    {proposals?.map(proposal => <article key={JSON.stringify([proposal.service_category_id, proposal.city_key, proposal.urgency])} className="review-summary">
      <h4>{proposal.service_name} · <span className="capitalize">{proposal.city_key} · {proposal.urgency}</span></h4>
      <p>Proposed <strong>{range(proposal.low_zar, proposal.high_zar)} per job</strong> based on {proposal.job_count} jobs.</p>
      <p>{proposal.approved_low_zar !== null && proposal.approved_high_zar !== null
        ? `Published range ${range(proposal.approved_low_zar, proposal.approved_high_zar)} per job.`
        : "No published per-job range yet. The verified hourly catalogue applies where available."}</p>
      <button className="btn btn-outline-dark" type="button" disabled={busy} onClick={() => void approve(proposal)}>Approve and publish</button>
    </article>)}
  </section>;
}
