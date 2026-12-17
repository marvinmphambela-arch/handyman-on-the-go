"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import JobRadarVisual from "@/components/job-radar-visual";
import CancelOpenRequestButton from "@/components/cancel-open-request-button";
import AcceptOfferButton from "@/components/accept-offer-button";
import { createClient } from "@/lib/supabase/client";
import CustomerOfferCard, { type CustomerOfferProfile } from "@/components/customer-offer-card";

type SearchState = {
  job_status: string;
  matched_at_posting: boolean;
  offers: ({
    id: string;
    amount_zar: number;
    estimated_arrival_minutes: number | null;
    message: string | null;
    rating?: { average: number | null; review_count: number };
  } & CustomerOfferProfile)[];
};

export default function LiveJobSearch({ jobId, title, location, photoWarning, transport }: {
  jobId: string;
  title: string;
  location: string;
  photoWarning: string;
  transport?: boolean;
}) {
  const refreshSearch = useRef<(() => void) | null>(null);
  const [search, setSearch] = useState<SearchState | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const isClosed = cancelled || Boolean(search && search.job_status !== "open");

  useEffect(() => {
    if (isClosed) return;
    const supabase = createClient();
    let active = true;
    let request: AbortController | null = null;
    let queued = false;
    async function refresh() {
      if (!active || document.hidden) return;
      if (request) {
        queued = true;
        return;
      }
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const { data, error } = await supabase.rpc("get_customer_job_search", {
          p_job_id: jobId
        }).abortSignal(controller.signal).maybeSingle();
        if (!active) return;
        setUnavailable(Boolean(error || !data));
        if (data) setSearch(data as SearchState);
      } catch {
        if (active) setUnavailable(true);
      } finally {
        window.clearTimeout(timeout);
        request = null;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    }

    refreshSearch.current = () => void refresh();

    const channel = supabase.channel(`customer-search:${jobId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "notifications", filter: `job_id=eq.${jobId}`
      }, () => void refresh())
      .subscribe();
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      refreshSearch.current = null;
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      void supabase.removeChannel(channel);
    };
  }, [jobId, isClosed]);

  const offers = search?.offers ?? [];
  const heading = cancelled ? "Request cancelled" : isClosed
    ? (search?.job_status === "confirmed" ? "Booking confirmed" : "Request status updated")
    : offers.length ? `${offers.length} ${offers.length === 1 ? "offer" : "offers"} to review`
    : unavailable ? "Your request is posted"
    : !search ? "Checking for nearby handymen"
    : search.matched_at_posting ? "Waiting for offers" : "No nearby matches yet";

  return <section className="request-card modern-live-request" aria-labelledby="live-search-heading">
    <div className={`job-radar-card ${offers.length && !isClosed ? "has-opportunities" : ""} ${isClosed || unavailable ? "is-paused" : ""}`}>
      <div className="job-radar-copy" role="status">
        <h2 id="live-search-heading">{heading}</h2>
        {!isClosed && !unavailable && offers.length === 0 && search && <p>
          {search.matched_at_posting
            ? "Nearby handymen who matched your request were notified. Their offers will appear here."
            : "Your request stays open for eligible handymen in your area. Any offers will appear here."}
        </p>}
        {unavailable && <p>Live updates are temporarily unavailable. We’ll keep trying while this page is open.</p>}
      </div>
      <JobRadarVisual />
    </div>
    <div className="live-request-location"><strong>{title}</strong><span>{location}</span></div>
    {photoWarning && <p className="form-error" role="alert">{photoWarning}</p>}
    {!isClosed && offers.length > 0 && <div className="job-list">
      <h3>Compare offers ({offers.length})</h3>
      {offers.map(offer => <CustomerOfferCard key={offer.id} offer={offer} profile={offer} rating={offer.rating} transportJobStatus={transport ? search?.job_status : undefined}>
        <AcceptOfferButton offerId={offer.id} disabled={unavailable} />
      </CustomerOfferCard>)}
    </div>}
    {cancelled && <p>No cancellation fee applies.</p>}
    {!isClosed && <p className="form-hint">You can leave this screen and check the request in your account.</p>}
    <div className="live-request-actions">
    {!isClosed && unavailable && <button type="button" className="btn btn-outline-dark" onClick={() => refreshSearch.current?.()}>Retry live updates</button>}
    {!isClosed && <CancelOpenRequestButton jobId={jobId} onCancelled={() => setCancelled(true)} />}
    <Link href={`/account#job-${jobId}`} className="btn btn-navy">View request in my account</Link>
    </div>
  </section>;
}
