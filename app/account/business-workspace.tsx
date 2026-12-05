"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export type CustomerBusiness = {
  id: string;
  name: string;
  billing_email: string;
  billing_address: string | null;
};

export default function BusinessWorkspace({ business, jobs }: {
  business: CustomerBusiness | null;
  jobs: { id: string; title: string; status: string }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name") ?? "").trim(),
      billing_email: String(form.get("billing_email") ?? "").trim(),
      billing_address: String(form.get("billing_address") ?? "").trim() || null
    };
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const table = createClient().from("customer_businesses");
      const result = business
        ? await table.update(values).eq("id", business.id).select("id").single()
        : await table.insert(values).select("id").single();
      if (result.error) throw result.error;
      setMessage(business ? "Business details saved." : "Your business workspace is ready.");
      setEditing(false);
      router.refresh();
    } catch {
      setError("We couldn’t save your business details. Check the form and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="request-card" id="business-workspace">
    <h2>{business?.name ?? "Business workspace"}</h2>
    {message && <p className="success-note" role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {editing ? <form className="form-step" onSubmit={save}>
      <label className="field-label" htmlFor="business-name">Business name</label>
      <input name="name" id="business-name" minLength={2} maxLength={120} required defaultValue={business?.name} />
      <label className="field-label" htmlFor="billing-email">Billing email</label>
      <input name="billing_email" id="billing-email" type="email" maxLength={254} required defaultValue={business?.billing_email} />
      <label className="field-label" htmlFor="billing-address">Billing address (optional)</label>
      <textarea name="billing_address" id="billing-address" maxLength={500} rows={2} defaultValue={business?.billing_address ?? ""} />
      <div className="button-row">
        <button type="submit" className="btn btn-orange" disabled={busy}>{busy ? "Saving…" : business ? "Save business details" : "Register business"}</button>
        <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
      </div>
    </form> : business ? <>
      <p className="form-hint">Billing email {business.billing_email}</p>
      <div className="button-row">
        <Link href="/request?business=1" className="btn btn-orange">Post a business job</Link>
        <button type="button" className="btn btn-outline-dark" onClick={() => setEditing(true)}>Edit billing details</button>
      </div>
      <h3>Business booking history</h3>
      {jobs.length === 0 ? <p className="form-hint">Your business requests and bookings will appear here.</p>
        : <ul>{jobs.map(job => <li key={job.id}>
          <a href={`#job-${job.id}`} onClick={() => {
            const card = document.getElementById(`job-${job.id}`);
            const group = card?.closest<HTMLDetailsElement>("details.customer-job-group");
            const details = card?.querySelector<HTMLDetailsElement>("details.customer-job-details");
            if (group) group.open = true;
            if (details) details.open = true;
          }}>{job.title}</a> · {job.status.replaceAll("_", " ")}
          {job.status === "completed" && <> · <Link href={`/account/receipt/${job.id}`}>View service receipt</Link></>}
        </li>)}</ul>}
    </> : <>
      <p>Register your business to save job sites and keep business bookings and receipts together.</p>
      <button type="button" className="btn btn-outline-dark" onClick={() => setEditing(true)}>Register a business</button>
    </>}
  </section>;
}
