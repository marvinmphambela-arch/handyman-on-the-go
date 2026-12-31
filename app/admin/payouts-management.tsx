"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import styles from "./dashboard.module.css";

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

function PayoutCard({ payout }: { payout: Payout }) {
  return (
    <article className={styles.payoutCard}>
      <header className={styles.payoutHeader}>
        <div className={styles.payoutRecipient}>
          <h3>{payout.handyman_name || "Handyman name unavailable"}</h3>
          <p>{payout.payout_type === "weekly" ? "Weekly payout" : "Instant withdrawal"}</p>
        </div>
        <dl className={styles.netPayout}>
          <dt>Net payout</dt>
          <dd>{money.format(payout.net_zar)}</dd>
        </dl>
        <p className={styles.payoutTime}>
          Requested <time dateTime={payout.requested_at}>{dateTime.format(new Date(payout.requested_at))}</time> SAST
        </p>
        <dl className={styles.payoutStatuses}>
          <div>
            <dt>App status</dt>
            <dd data-status={payout.payout_status}>{statusLabel(payout.payout_status)}</dd>
          </div>
          <div>
            <dt>Paystack status</dt>
            <dd data-status={payout.transfer_status ?? undefined}>{statusLabel(payout.transfer_status)}</dd>
          </div>
        </dl>
      </header>
      <details className={styles.payoutDisclosure}>
        <summary>View payout details</summary>
        <dl className={styles.payoutFacts}>
          <div><dt>Gross amount</dt><dd>{money.format(payout.gross_zar)}</dd></div>
          <div><dt>Fee</dt><dd>{money.format(payout.fee_zar)}</dd></div>
          <div className={styles.processedAt}>
            <dt>Processed (SAST)</dt>
            <dd>{payout.processed_at
              ? <time dateTime={payout.processed_at}>{dateTime.format(new Date(payout.processed_at))}</time>
              : "Not recorded"}</dd>
          </div>
          <div className={styles.transferReference}>
            <dt>Transfer reference</dt>
            <dd>{payout.transfer_reference ? <code>{payout.transfer_reference}</code> : "Not recorded"}</dd>
          </div>
        </dl>
      </details>
    </article>
  );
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

  return <div className={styles.payouts}>
    <form className={styles.payoutSearch} onSubmit={submit}>
      <div className={styles.searchField}>
        <label htmlFor="admin-payout-search">Search payouts</label>
        <input id="admin-payout-search" type="search" value={query}
          placeholder="Name or transfer reference" onChange={event => setQuery(event.target.value)} />
      </div>
      <div>
        <label htmlFor="admin-payout-status">Filter by status</label>
        <select id="admin-payout-status" value={filter} onChange={event => setFilter(event.target.value)}>
          {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <button className="btn btn-orange" type="submit" disabled={loading}>Search</button>
    </form>

    {loading && <p className={styles.payoutMessage} role="status">Loading payouts…</p>}
    {error && <p className="form-error" role="alert">Payouts could not be loaded. Try searching again.</p>}
    {!loading && !error && <>
      {rows.length === 0 ? <p className={styles.payoutMessage} role="status">No payouts match this search.</p> : (
        <div className={styles.payoutList}>
          {rows.slice(0, pageSize).map(payout => <PayoutCard key={payout.payout_id} payout={payout} />)}
        </div>
      )}
      {(search.offset > 0 || rows.length > pageSize) && <nav className={styles.payoutPages} aria-label="Payout pages">
        <button type="button" className="btn btn-outline-dark" disabled={search.offset === 0}
          onClick={() => void load({ ...search, offset: search.offset - pageSize })}>Previous</button>
        <span>Page {search.offset / pageSize + 1}</span>
        <button type="button" className="btn btn-outline-dark" disabled={rows.length <= pageSize}
          onClick={() => void load({ ...search, offset: search.offset + pageSize })}>Next</button>
      </nav>}
    </>}
  </div>;
}
