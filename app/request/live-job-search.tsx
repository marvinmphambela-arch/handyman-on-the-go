"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CustomerSearchMap from "./customer-search-map";
import CancelOpenRequestButton from "@/components/cancel-open-request-button";
import AcceptOfferButton from "@/components/accept-offer-button";
import { createClient } from "@/lib/supabase/client";
import { arrivalLabel } from "@/lib/arrival-label";

type SearchState = {
  job_status: string;
  matched_at_posting: boolean;
  offers: {
    id: string;
    amount_zar: number;
    estimated_arrival_minutes: number | null;
    message: string | null;
  }[];
};

export default function LiveJobSearch({ jobId, title, location, photoWarning, latitude, longitude }: {
  jobId: string;
  title: string;
  location: string;
  photoWarning: string;
  latitude: number | null;
  longitude: number | null;
}) {
  const [search, setSearch] = useState<SearchState | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const isClosed = cancelled || Boolean(search && search.job_status !== "open");

  useEffect(() => {
    if (isClosed) return;
    const supabase = createClient();
    let active = true;
    let pending = false;
    async function refresh() {
      if (!active || pending || document.hidden) return;
      pending = true;
      try {
        const { data, error } = await supabase.rpc("get_customer_job_search", {
          p_job_id: jobId
        }).maybeSingle();
        if (!active) return;
        setUnavailable(Boolean(error || !data));
        if (data) setSearch(data as SearchState);
      } catch {
        if (active) setUnavailable(true);
      } finally {
        pending = false;
      }
    }

    const channel = supabase.channel(`customer-search:${jobId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "notifications", filter: `job_id=eq.${jobId}`
      }, () => void refresh())
      .subscribe();
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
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

  return <section className="request-card" aria-labelledby="live-search-heading">
    <div role="status">
      <h2 id="live-search-heading">{heading}</h2>
      {!isClosed && !unavailable && offers.length === 0 && search && <p>
        {search.matched_at_posting
          ? "Nearby handymen who matched your request were notified. Their offers will appear here."
          : "Your request stays open for eligible handymen in your area. Any offers will appear here."}
      </p>}
      {unavailable && <p>Live updates are temporarily unavailable. We’ll keep trying while this page is open.</p>}
    </div>
    <CustomerSearchMap latitude={latitude} longitude={longitude} searching={!isClosed && !unavailable && offers.length === 0} />
    <p><strong>{title}</strong> · {location}</p>
    {photoWarning && <p className="form-error" role="alert">{photoWarning}</p>}
    {!isClosed && offers.length > 0 && <div className="job-list">
      {offers.map(offer => <article className="review-summary" key={offer.id}>
        <div className="review-row"><small>OFFER PRICE</small><b>R{offer.amount_zar.toLocaleString("en-ZA")}</b></div>
        <div className="review-row"><small>ESTIMATED ARRIVAL</small><b>{arrivalLabel(offer.estimated_arrival_minutes)}</b></div>
        {offer.message && <p>{offer.message}</p>}
        <AcceptOfferButton offerId={offer.id} disabled={unavailable} />
      </article>)}
    </div>}
    {cancelled && <p>No cancellation fee applies.</p>}
    {!isClosed && <p className="form-hint">You can leave this screen and check the request in your account.</p>}
    {!isClosed && <CancelOpenRequestButton jobId={jobId} onCancelled={() => setCancelled(true)} />}
    <Link href={`/account#job-${jobId}`} className="btn btn-dark">View request in my account</Link>
  </section>;
}
