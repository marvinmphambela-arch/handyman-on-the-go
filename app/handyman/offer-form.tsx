"use client";

import { fairPriceGuidanceEnabled } from "@/lib/fairprice-visibility";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import FairPriceGuidance from "../fairprice-guidance";

type Offer = {
  id: string;
  amount_zar: number;
  message: string | null;
  estimated_arrival_minutes: number | null;
  status: string;
};

export default function HandymanOfferForm({ jobId, service, city, suburb, urgency, province, crewSize, hasProfilePhoto }: {
  hasProfilePhoto: boolean | null;
  jobId: string; service: string; city: string; suburb: string | null; urgency: string; province: string | null; crewSize: number;
}) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [arrival, setArrival] = useState("60");
  const [loading, setLoading] = useState(true);
  const [walletBalance, setWalletBalance] = useState(0);
  const [pendingCommission, setPendingCommission] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [photoRequiredByServer, setPhotoRequiredByServer] = useState(false);
  const needsPhoto = photoRequiredByServer || (hasProfilePhoto === false && (!offer || offer.status === "rejected"));

  useEffect(() => {
    let active = true;
    async function loadOffer() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (active) { setError("Please sign in again."); setLoading(false); } return; }
      const [{ data, error: loadError }, { data: wallet }, { data: pendingDebits }] = await Promise.all([supabase
        .from("job_offers")
        .select("id, amount_zar, message, estimated_arrival_minutes, status")
        .eq("job_id", jobId)
        .eq("handyman_id", user.id)
        .maybeSingle(), supabase.from("handyman_access_wallets").select("balance_zar").eq("handyman_id", user.id).maybeSingle(), supabase.from("handyman_access_wallet_transactions").select("amount_zar").eq("handyman_id", user.id).eq("transaction_type", "commission_debit").eq("status", "pending")]);
      if (!active) return;
      setWalletBalance(wallet?.balance_zar ?? 0);
      setPendingCommission((pendingDebits ?? []).reduce((sum, item) => sum + item.amount_zar, 0));
      if (loadError) setError("We couldn't load your offer. Please refresh the page.");
      else if (data) {
        setOffer(data as Offer);
        setAmount(String(data.amount_zar));
        setMessage(data.message ?? "");
        setArrival(String(data.estimated_arrival_minutes ?? 60));
      }
      setLoading(false);
    }
    loadOffer();
    return () => { active = false; };
  }, [jobId]);

  useEffect(() => {
    if (hasProfilePhoto) setPhotoRequiredByServer(false);
  }, [hasProfilePhoto]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (needsPhoto) return;
    setSaving(true); setError(""); setNotice("");
    const price = Number(amount);
    const eta = Number(arrival);
    if (!Number.isSafeInteger(price) || price < 1) {
      setError("Enter a whole-number offer greater than R0."); setSaving(false); return;
    }
    if (!Number.isInteger(eta) || eta < 1 || eta > 10080) {
      setError("Enter an arrival estimate between 1 and 10,080 minutes."); setSaving(false); return;
    }
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setError("Please sign in again."); setSaving(false); return; }
    const values = {
      amount_zar: price,
      message: message.trim() || null,
      estimated_arrival_minutes: eta
    };
    const result = offer
      ? await supabase.from("job_offers").update({ ...values, ...(offer.status === "rejected" ? { status: "pending" } : {}) }).eq("id", offer.id).eq("status", offer.status).select("id, amount_zar, message, estimated_arrival_minutes, status").single()
      : await supabase.from("job_offers").insert({ job_id: jobId, handyman_id: user.id, ...values, status: "pending" }).select("id, amount_zar, message, estimated_arrival_minutes, status").single();
    if (result.error || !result.data) {
      if (result.error?.message === "handyman_offer_profile_photo_required") {
        setPhotoRequiredByServer(true);
        setSaving(false);
        return;
      }
      setError(result.error?.code === "23505"
        ? "You already have an offer on this job. Refresh the page to load it."
        : result.error
          ? `Offer save failed (${result.error.code ?? "unknown"}): ${result.error.message}${result.error.details ? " — " + result.error.details : ""}`
          : "The offer was not saved. Please refresh and try again.");
    } else {
      setOffer(result.data as Offer);
      setNotice(offer?.status === "rejected" ? "Your revised offer has been resubmitted to the customer." : offer ? "Your pending offer has been updated." : "Your offer has been sent to the customer.");
    }
    setSaving(false);
  }

  if (loading) return <p className="form-hint">Checking your offer…</p>;
  if (offer && !["pending", "rejected"].includes(offer.status)) return <p className="privacy-note">Your offer is currently {offer.status}. It can no longer be edited here.</p>;

  if (needsPhoto) return <div className="offer-form">
    <h3>Add a profile photo to send offers</h3>
    <p className="form-hint">Use a clear photo of your face so customers can recognise you.</p>
    <Link className="btn btn-navy" href="/handyman?section=profile#my-profile">Add profile photo</Link>
  </div>;

  return <form className="offer-form" onSubmit={submit}>
    <h3>{offer?.status === "rejected" ? "Revise your offer" : offer ? "Update your offer" : "Make an offer"}</h3>
    {offer?.status === "rejected" && <p className="form-hint">Your previous offer was declined. You can change your price or details and send a revised offer while this job remains open.</p>}
    <p className="form-hint">Access Wallet balance: <strong>R{walletBalance.toLocaleString("en-ZA")}</strong>. You need at least R10 to submit an offer.</p>
    {pendingCommission > 0 && <p className="form-error" role="alert">You have R{pendingCommission.toLocaleString("en-ZA")} in outstanding commission. Top up your Access Wallet to settle it before submitting another offer.</p>}
    {walletBalance < 10 && pendingCommission === 0 && <p className="form-error" role="alert">Your Access Wallet is below R10. Top up your wallet in the Earnings tab before submitting an offer.</p>}
    {fairPriceGuidanceEnabled && <FairPriceGuidance service={service} city={city} suburb={suburb} urgency={urgency} province={province} />}
    <label className="field-label" htmlFor={`offer-price-${jobId}`}>Your price (R)</label>
    <input id={`offer-price-${jobId}`} type="number" min="1" step="1" required value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 650" />
    {crewSize > 1 && <p className="form-hint">Quote for the whole job and say how many people you’ll bring and which skills your crew can cover.</p>}
    <label className="field-label" htmlFor={`offer-message-${jobId}`}>What does your quote include? (optional)</label>
    <textarea id={`offer-message-${jobId}`} rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} placeholder="Describe the work included and clarify whether materials or call-out charges are included." />
    <label className="field-label" htmlFor={`offer-arrival-${jobId}`}>Estimated arrival</label>
    <select className="choice-select" id={`offer-arrival-${jobId}`} required value={arrival} onChange={e => setArrival(e.target.value)}>
      <option value="15">15 minutes</option>
      <option value="30">30 minutes</option>
      <option value="45">45 minutes</option>
      <option value="60">1 hour</option>
      <option value="90">1 hour 30 minutes</option>
      <option value="120">2 hours</option>
      <option value="180">3 hours</option>
      <option value="240">4 hours</option>
      <option value="480">Later today (within 8 hours)</option>
      <option value="1440">Tomorrow (within 24 hours)</option>
    </select>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="privacy-note" role="status">{notice}</p>}
    <button className="btn btn-orange" type="submit" disabled={saving || walletBalance < 10 || pendingCommission > 0}>{saving ? "Saving…" : offer?.status === "rejected" ? "Resubmit revised offer" : offer ? "Update my offer" : "Send my offer"}</button>
  </form>;
}
