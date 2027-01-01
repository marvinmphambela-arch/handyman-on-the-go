import TransportOfferVehicle from "./transport-offer-vehicle";
import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import HandymanProfilePhoto from "./handyman-profile-photo";
import { arrivalLabel } from "@/lib/arrival-label";

export type CustomerOfferProfile = {
  handyman_name: string | null;
  identity_verified: boolean | null;
  photo_path?: string | null;
};

export type CustomerOffer = {
  id: string;
  status?: string;
  amount_zar: number;
  callout_fee_zar: number | null;
  labour_amount_zar: number | null;
  estimated_arrival_minutes: number | null;
  message: string | null;
};

export default function CustomerOfferCard({ offer, profile, rating, transportJobStatus, children }: {
  offer: CustomerOffer;
  profile?: CustomerOfferProfile;
  rating?: { average: number | null; review_count: number };
  transportJobStatus?: string;
  children?: ReactNode;
}) {
  const calloutFee = offer.callout_fee_zar;
  const labour = offer.labour_amount_zar;
  const itemised = calloutFee != null && labour != null;
  const otherCosts = itemised ? offer.amount_zar - calloutFee - labour : 0;

  return <article className="review-summary customer-offer">
    <header className="customer-offer-provider">
      <HandymanProfilePhoto key={profile?.photo_path ?? ""} path={profile?.photo_path} preview />
      <div>
        <h4><Link href={`/reviews/handyman/${offer.id}`}>{profile?.handyman_name || "Handyman profile"}</Link></h4>
        {rating && <p>{rating.average === null ? "No reviews yet" : `★ ${rating.average.toFixed(1)} · ${rating.review_count} ${rating.review_count === 1 ? "review" : "reviews"}`}</p>}
        {profile?.identity_verified && <p className="customer-offer-verified"><ShieldCheck size={16} aria-hidden="true" /> Identity verified</p>}
      </div>
    </header>
    <dl className="customer-offer-metrics">
      <div><dt>Total offer</dt><dd>R{offer.amount_zar.toLocaleString("en-ZA")}</dd></div>
      <div><dt>Estimated arrival</dt><dd>{arrivalLabel(offer.estimated_arrival_minutes)}</dd></div>
      {itemised && <>
        <div><dt>Call-out fee</dt><dd>R{calloutFee.toLocaleString("en-ZA")}</dd></div>
        <div><dt>Labour</dt><dd>R{labour.toLocaleString("en-ZA")}</dd></div>
        {otherCosts > 0 && <div><dt>Other included costs</dt><dd>R{otherCosts.toLocaleString("en-ZA")}</dd></div>}
      </>}
    </dl>
    {!itemised && <p className="form-hint customer-offer-legacy">Price breakdown unavailable for this earlier offer.</p>}
    <div className="review-row">
      <small>WORK INCLUDED</small>
      <p className="customer-offer-scope">{offer.message?.trim() || "Work details unavailable for this offer."}</p>
    </div>
    {transportJobStatus && <TransportOfferVehicle key={`${offer.id}-${transportJobStatus}-${offer.status ?? ""}`}
      offerId={offer.id} revision={JSON.stringify([offer.amount_zar, offer.message, offer.estimated_arrival_minutes])} />}
    {children}
  </article>;
}
