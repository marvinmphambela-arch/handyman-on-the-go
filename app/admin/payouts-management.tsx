"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type Payout = {
  payout_id: string;
  handyman_name: string | null;
  payout_type: string;
  payout_status: string;
  gross_zar: number;
  fee_zar: number;
  net_zar: number;
  transfer_reference: string | null;
  transfer_status: string | null;
  requested_at: string;
  processed_at: string | null;
};

const pageSize = 25;
const statuses = [
  ["", "All statuses"], ["requested", "Requested"], ["processing", "Processing"],
  ["otp", "Awaiting OTP"], ["paid", "Paid"], ["failed", "Failed"], ["cancelled", "Cancelled"]
];
const money = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
const dateTime = new Intl.DateTimeFormat("en-ZA", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg"
});

function statusLabel(status: string | null) {
  if (status === "otp") return "Awaiting OTP";
  if (!status) return "Not recorded";
  return status.replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());
}

export default function PayoutsManagement() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState({ query: "", filter: "", offset: 0 });
  const [rows, setRows] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (next: typeof search) => {
    setLoading(true);
    setError(false);
    try {
      const { data, error: rpcError } = await createClient().rpc("admin_search_handyman_payouts", {
        p_search: next.query || null, p_status: next.filter || null,
        p_limit: pageSize + 1, p_offset: next.offset
      });
      if (rpcError) throw rpcError;
      setRows((data ?? []) as Payout[]);
      setSearch(next);
    } catch {
      setRows([]);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load({ query: "", filter: "", offset: 0 }); }, [load]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loading) void load({ query: query.trim(), filter, offset: 0 });
  }

  return <section className="request-card">
    <form onSubmit={submit} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: 12, alignItems: "end" }}>
      <div>
        <label className="field-label" htmlFor="admin-payout-search">Search payouts</label>
        <input id="admin-payout-search" className="form-input" type="search" value={query}
          placeholder="Handyman name or transfer reference" onChange={event => setQuery(event.target.value)} />
      </div>
      <div>
        <label className="field-label" htmlFor="admin-payout-status">Filter by status</label>
        <select id="admin-payout-status" className="form-input" value={filter} onChange={event => setFilter(event.target.value)}>
          {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <button className="btn btn-orange" type="submit" disabled={loading}>Search</button>
    </form>

    {loading && <p className="form-hint" role="status">Loading payouts…</p>}
    {error && <p className="form-error" role="alert">Payouts could not be loaded. Try searching again.</p>}
    {!loading && !error && <>
      {rows.length === 0 && <p className="form-hint">No payouts match this search.</p>}
      <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
        {rows.slice(0, pageSize).map(payout => <article key={payout.payout_id} className="review-summary">
          <h3>{payout.handyman_name || "Handyman name unavailable"}</h3>
          <p>{payout.payout_type === "weekly" ? "Weekly payout" : "Instant withdrawal"}</p>
          <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))", gap: 12 }}>
            <div><dt>App status</dt><dd>{statusLabel(payout.payout_status)}</dd></div>
            <div><dt>Last recorded Paystack status</dt><dd>{statusLabel(payout.transfer_status)}</dd></div>
            <div><dt>Gross amount</dt><dd>{money.format(payout.gross_zar)}</dd></div>
            <div><dt>Fee</dt><dd>{money.format(payout.fee_zar)}</dd></div>
            <div><dt>Net payout</dt><dd>{money.format(payout.net_zar)}</dd></div>
            <div><dt>Requested (SAST)</dt><dd>{dateTime.format(new Date(payout.requested_at))}</dd></div>
            {payout.processed_at && <div><dt>Processed (SAST)</dt><dd>{dateTime.format(new Date(payout.processed_at))}</dd></div>}
          </dl>
          <p style={{ overflowWrap: "anywhere" }}>Transfer reference {payout.transfer_reference || "not recorded"}</p>
        </article>)}
      </div>
      {(search.offset > 0 || rows.length > pageSize) && <div className="button-row" style={{ marginTop: 16 }}>
        <button type="button" className="btn btn-outline-dark" disabled={search.offset === 0}
          onClick={() => void load({ ...search, offset: search.offset - pageSize })}>Previous</button>
        <span className="form-hint">Page {search.offset / pageSize + 1}</span>
        <button type="button" className="btn btn-outline-dark" disabled={rows.length <= pageSize}
          onClick={() => void load({ ...search, offset: search.offset + pageSize })}>Next</button>
      </div>}
    </>}
  </section>;
}
