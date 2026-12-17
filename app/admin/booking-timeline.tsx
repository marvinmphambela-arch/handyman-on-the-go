"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const labels: Record<string, string> = {
  posted: "Posted",
  accepted: "Offer accepted",
  started: "Work started",
  completed: "Completed",
  cancelled: "Cancelled",
  reopened: "Reopened",
};

const formatTime = new Intl.DateTimeFormat("en-ZA", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Johannesburg",
});

export function bookingTimeLabel(value: string) {
  return `${formatTime.format(new Date(value))} SAST`;
}

type TimelineEvent = { milestone: string; occurred_at: string };

export default function BookingTimeline({ jobId, status, postedAt, acceptedOffer }: {
  jobId: string;
  status: string;
  postedAt: string;
  acceptedOffer: boolean;
}) {
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    if (loading) return;
    setLoading(true);
    setError(false);
    try {
      const result = await createClient().rpc("admin_get_booking_timeline", { p_job_id: jobId });
      if (result.error) setError(true);
      else setEvents((result.data ?? []) as TimelineEvent[]);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  const known = events?.length ? events : [{ milestone: "posted", occurred_at: postedAt }];
  const expected = [
    ...(acceptedOffer || ["confirmed", "in_progress", "completed"].includes(status) ? ["accepted"] : []),
    ...(["in_progress", "completed"].includes(status) ? ["started"] : []),
    ...(["completed", "cancelled"].includes(status) ? [status] : []),
  ];
  const missing = expected.filter(milestone => !known.some(event => event.milestone === milestone));

  return <details className="review-summary" style={{ marginTop: 12 }}
    onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary>Booking timeline</summary>
    {loading && <p role="status" className="form-hint">Loading timeline…</p>}
    {error && <p className="form-hint">Timeline unavailable. Close and reopen to retry.</p>}
    <dl>
      {known.map((event, index) => <div className="review-row" key={index}>
        <dt>{labels[event.milestone] ?? event.milestone}</dt>
        <dd><time dateTime={event.occurred_at}>{bookingTimeLabel(event.occurred_at)}</time></dd>
      </div>)}
      {events && !error && missing.map(milestone => <div className="review-row" key={milestone}>
        <dt>{labels[milestone]}</dt>
        <dd>Time not recorded</dd>
      </div>)}
    </dl>
  </details>;
}
