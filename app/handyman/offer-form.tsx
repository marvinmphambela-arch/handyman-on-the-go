"use client";

import { fairPriceGuidanceEnabled } from "@/lib/fairprice-visibility";

import Link from "next/link";
import { RUBBLE_REMOVAL, transportServices } from "@/lib/transport-services";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import FairPriceGuidance from "../fairprice-guidance";

type Offer = {
  id: string;
  amount_zar: number;
  callout_fee_zar: number | null;
  labour_amount_zar: number | null;
  message: string | null;
  estimated_arrival_minutes: number | null;
  status: string;
};

const offerColumns = "id, amount_zar, callout_fee_zar, labour_amount_zar, message, estimated_arrival_minutes, status";

export default function HandymanOfferForm({ jobId, service, city, suburb, urgency, province, crewSize, hasProfilePhoto }: {
  hasProfilePhoto: boolean | null;
  jobId: string; service: string; city: string; suburb: string | null; urgency: string; province: string | null; crewSize: number;
}) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [callout, setCallout] = useState("");
  const [labour, setLabour] = useState("");
  const [otherCosts, setOtherCosts] = useState("");
  const [message, setMessage] = useState("");
  const transport = transportServices.includes(service);
  const [vehicleFeatureReady, setVehicleFeatureReady] = useState(false);
  const [needsVehicle, setNeedsVehicle] = useState(false);
  const [loadingIncluded, setLoadingIncluded] = useState("");
  const [disposalIncluded, setDisposalIncluded] = useState("");
  const [arrival, setArrival] = useState("60");
  const [loading, setLoading] = useState(true);
  const [walletBalance, setWalletBalance] = useState(0);
  const [pendingCommission, setPendingCommission] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [photoRequiredByServer, setPhotoRequiredByServer] = useState(false);
  const needsPhoto = photoRequiredByServer || (hasProfilePhoto === false && (!offer || offer.status === "rejected"));
  const calloutFee = Number(callout);
  const labourAmount = Number(labour);
  const additionalCosts = Number(otherCosts);
  const total = calloutFee + labourAmount + additionalCosts;

  useEffect(() => {
    let active = true;
    async function loadOffer() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (active) { setError("Please sign in again."); setLoading(false); } return; }
      const [{ data, error: loadError }, { data: wallet }, { data: pendingDebits }] = await Promise.all([supabase
        .from("job_offers")
        .select(offerColumns)
        .eq("job_id", jobId)
        .eq("handyman_id", user.id)
        .maybeSingle(), supabase.from("handyman_access_wallets").select("balance_zar").eq("handyman_id", user.id).maybeSingle(), supabase.from("handyman_access_wallet_transactions").select("amount_zar").eq("handyman_id", user.id).eq("transaction_type", "commission_debit").eq("status", "pending")]);
      if (transport) {
        const [vehicle, quote] = await Promise.all([
          supabase.from("transport_vehicle_profiles").select("*").eq("handyman_id", user.id).maybeSingle(),
          data ? supabase.from("job_offers").select("transport_loading_included, transport_disposal_included").eq("id", data.id).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);
        if (!active) return;
        setVehicleFeatureReady(!vehicle.error);
        setNeedsVehicle(!vehicle.error && (
          !vehicle.data || ("photo_paths" in vehicle.data && vehicle.data.photo_paths?.length !== 4)
        ));
        setLoadingIncluded(quote.data?.transport_loading_included == null ? "" : String(quote.data.transport_loading_included));
        setDisposalIncluded(quote.data?.transport_disposal_included == null ? "" : String(quote.data.transport_disposal_included));
      }
      if (!active) return;
      setWalletBalance(wallet?.balance_zar ?? 0);
      setPendingCommission((pendingDebits ?? []).reduce((sum, item) => sum + item.amount_zar, 0));
      if (loadError) setError("We couldn't load your offer. Please refresh the page.");
      else if (data) {
        setOffer(data);
        setCallout(data.callout_fee_zar?.toString() ?? "");
        setLabour(data.labour_amount_zar?.toString() ?? "");
        if (data.callout_fee_zar !== null && data.labour_amount_zar !== null) {
          const remaining = data.amount_zar - data.callout_fee_zar - data.labour_amount_zar;
          setOtherCosts(remaining > 0 ? String(remaining) : "");
        }
        setMessage(data.message ?? "");
        setArrival(String(data.estimated_arrival_minutes ?? 60));
      }
      setLoading(false);
    }
    loadOffer();
    return () => { active = false; };
  }, [jobId, transport]);

  useEffect(() => {
    if (hasProfilePhoto) setPhotoRequiredByServer(false);
  }, [hasProfilePhoto]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || needsPhoto || needsVehicle) return;
    if (transport && vehicleFeatureReady && (!loadingIncluded || (service === RUBBLE_REMOVAL && !disposalIncluded))) {
      setError("Select what is included in your transport quote.");
      return;
    }
    const eta = Number(arrival);
    if (!callout || !labour || [calloutFee, labourAmount, additionalCosts].some(amount => !Number.isInteger(amount) || amount < 0)
        || total < 1 || total > 2147483647) {
      setError("Enter the call-out fee and labour in whole rand. The total must be greater than R0.");
      return;
    }
    const workIncluded = message.trim();
    if (!workIncluded || workIncluded.length > 500) {
      setError("Describe the work included in your offer in up to 500 characters.");
      return;
    }
    if (!Number.isInteger(eta) || eta < 1 || eta > 10080) {
      setError("Enter an arrival estimate between 1 and 10,080 minutes.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setError("Please sign in again."); return; }
      const values = {
        amount_zar: total,
        callout_fee_zar: calloutFee,
        labour_amount_zar: labourAmount,
        message: workIncluded,
        estimated_arrival_minutes: eta,
        ...(transport && vehicleFeatureReady ? {
          transport_loading_included: loadingIncluded === "true",
          transport_disposal_included: service === RUBBLE_REMOVAL ? disposalIncluded === "true" : null,
        } : {}),
      };
      const result = offer
        ? await supabase.from("job_offers").update({ ...values, ...(offer.status === "rejected" ? { status: "pending" } : {}) }).eq("id", offer.id).eq("status", offer.status).select(offerColumns).single()
        : await supabase.from("job_offers").insert({ job_id: jobId, handyman_id: user.id, ...values, status: "pending" }).select(offerColumns).single();
      if (result.error || !result.data) {
        if (result.error?.message === "transport_vehicle_profile_required") {
          setNeedsVehicle(true);
          return;
        }
        if (result.error?.message === "handyman_offer_profile_photo_required") {
          setPhotoRequiredByServer(true);
          return;
        }
        setError(result.error?.code === "23505"
          ? "You already have an offer on this job. Refresh the page to load it."
          : result.error
            ? `Offer save failed (${result.error.code ?? "unknown"}): ${result.error.message}${result.error.details ? " — " + result.error.details : ""}`
            : "The offer was not saved. Please refresh and try again.");
      } else {
        setOffer(result.data);
        setNotice(offer?.status === "rejected" ? "Your revised offer has been resubmitted to the customer." : offer ? "Your pending offer has been updated." : "Your offer has been sent to the customer.");
      }
    } catch {
      setError("We could not confirm your offer. Refresh the page to check it before trying again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="form-hint">Checking your offer…</p>;
  if (offer && !["pending", "rejected"].includes(offer.status)) return <p className="privacy-note">Your offer is currently {offer.status}. It can no longer be edited here.</p>;

  if (needsPhoto) return <div className="offer-form">
    <h3>Add a profile photo to send offers</h3>
    <p className="form-hint">Use a clear photo of your face so customers can recognise you.</p>
    <Link className="btn btn-navy" href="/handyman?section=profile#my-profile">Add profile photo</Link>
  </div>;

  if (transport && needsVehicle) return <div className="offer-form">
    <p>Add your vehicle details and all four photos to send transport offers.</p>
    <Link className="btn btn-navy" href="/handyman?section=profile&vehicle=setup#transport-vehicle">Add vehicle details</Link>
  </div>;

  return <form className="offer-form" onSubmit={submit}>
    <h3>{offer?.status === "rejected" ? "Revise your offer" : offer ? "Update your offer" : "Make an offer"}</h3>
    {offer?.status === "rejected" && <p className="form-hint">Your previous offer was declined. You can change your price or details and send a revised offer while this job remains open.</p>}
    <p className="form-hint">Access Wallet balance: <strong>R{walletBalance.toLocaleString("en-ZA")}</strong>. You need at least R10 to submit an offer.</p>
    {pendingCommission > 0 && <p className="form-error" role="alert">You have R{pendingCommission.toLocaleString("en-ZA")} in outstanding commission. Top up your Access Wallet to settle it before submitting another offer.</p>}
    {walletBalance < 10 && pendingCommission === 0 && <p className="form-error" role="alert">Your Access Wallet is below R10. Top up your wallet in the Earnings tab before submitting an offer.</p>}
    {fairPriceGuidanceEnabled && <FairPriceGuidance service={service} city={city} suburb={suburb} urgency={urgency} province={province} />}
    {offer && offer.callout_fee_zar === null && <p className="form-hint">Your previous total was R{offer.amount_zar.toLocaleString("en-ZA")}. Break down the charges when you update this offer.</p>}
    <div className="offer-price-fields">
      <div>
        <label className="field-label" htmlFor={`offer-callout-${jobId}`}>Call-out fee (R)</label>
        <input id={`offer-callout-${jobId}`} type="number" min="0" step="1" required value={callout} onChange={e => setCallout(e.target.value)} />
      </div>
      <div>
        <label className="field-label" htmlFor={`offer-labour-${jobId}`}>Labour (R)</label>
        <input id={`offer-labour-${jobId}`} type="number" min="0" step="1" required value={labour} onChange={e => setLabour(e.target.value)} />
      </div>
    </div>
    <p className="form-hint offer-price-hint">Enter 0 when a charge does not apply.</p>
    <label className="field-label" htmlFor={`offer-other-costs-${jobId}`}>Materials or other included costs (R, optional)</label>
    <input id={`offer-other-costs-${jobId}`} type="number" min="0" step="1" value={otherCosts} onChange={e => setOtherCosts(e.target.value)} />
    <p className="offer-price-total">Total offer <output aria-live="polite">R{total.toLocaleString("en-ZA")}</output></p>
    {crewSize > 1 && <p className="form-hint">Quote for the whole job and say how many people you’ll bring and which skills your crew can cover.</p>}
    <label className="field-label" htmlFor={`offer-message-${jobId}`}>Describe the work included</label>
    <textarea id={`offer-message-${jobId}`} rows={3} required maxLength={500} value={message} onChange={e => setMessage(e.target.value)} placeholder="e.g. Replace the tap washer and check for leaks. The washer is included." />
    {transport && vehicleFeatureReady && <>
      <label className="field-label" htmlFor={`offer-loading-${jobId}`}>Loading and unloading help</label>
      <select className="choice-select" id={`offer-loading-${jobId}`} required value={loadingIncluded} onChange={event => setLoadingIncluded(event.target.value)}>
        <option value="">Choose what is included</option><option value="true">Included</option><option value="false">Excluded</option>
      </select>
      {service === RUBBLE_REMOVAL && <>
        <label className="field-label" htmlFor={`offer-disposal-${jobId}`}>Lawful disposal, including fees</label>
        <select className="choice-select" id={`offer-disposal-${jobId}`} required value={disposalIncluded} onChange={event => setDisposalIncluded(event.target.value)}>
          <option value="">Choose what is included</option><option value="true">Included</option><option value="false">Excluded</option>
        </select>
      </>}
    </>}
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
