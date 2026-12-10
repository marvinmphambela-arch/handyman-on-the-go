"use client";

import Link from "next/link";
import { useState } from "react";
import { Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const stars = [1, 2, 3, 4, 5];

export default function CustomerJobRating({ jobId, existingRating, handymanName, backHref = "/account" }: {
  jobId: string;
  existingRating: number | null;
  handymanName: string;
  backHref?: string;
}) {
  const [comment, setComment] = useState("");
  const [selected, setSelected] = useState(0);
  const [saved, setSaved] = useState(existingRating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error } = await createClient().rpc("submit_booking_review", {
        p_job_id: jobId, p_stars: selected, p_comment: comment
      });
      if (error || typeof data !== "number") throw error;
      setSaved(data);
    } catch {
      setError("We couldn’t save your rating. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (saved !== null) return <p className="success-note no-print" role="status">Your rating was saved. You gave {saved} out of 5 stars.</p>;

  return <section id="rating" className="request-card no-print" aria-labelledby="rating-heading">
    <h2 id="rating-heading">How was the job?</h2>
    <p>Rate your experience with {handymanName}.</p>
    <form onSubmit={submit}>
      <fieldset className="job-rating-stars" disabled={busy}>
        <legend className="field-label">Choose a rating out of five</legend>
        <div className="button-row">{stars.map(value => <label key={value} className="job-rating-star">
          <input type="radio" className="visually-hidden" name="job-rating" value={value}
            checked={value === selected} onChange={() => setSelected(value)} />
          <Star aria-hidden="true" size={25} fill={value <= selected ? "currentColor" : "none"} />
          <span className="visually-hidden">{value} {value === 1 ? "star" : "stars"}</span>
        </label>)}</div>
      </fieldset>
      <label className="field-label" htmlFor="booking-review-comment">Written review (optional)</label>
      <textarea id="booking-review-comment" value={comment} maxLength={500} rows={3} disabled={busy}
        placeholder="Describe your experience. Leave out addresses, contact and payment details."
        onChange={event => setComment(event.target.value)} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row">
        <button className="btn btn-orange" type="submit" disabled={!selected || busy}>{busy ? "Saving…" : "Submit rating"}</button>
        {!busy && <Link href={backHref} className="btn btn-outline-dark">Skip for now</Link>}
      </div>
    </form>
  </section>;
}
