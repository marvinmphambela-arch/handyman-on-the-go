import TransportOfferVehicle from "./transport-offer-vehicle";
import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import HandymanProfilePhoto from "./handyman-profile-photo";
import { arrivalLabel } from "@/lib/arrival-label";
import { splitOfferDetails } from "@/lib/offer-details";

export type CustomerOfferProfile = {
  handyman_name: string | null;
  identity_verified: boolean | null;
  photo_path?: string | null;
};

export default function CustomerOfferCard({ offer, profile, rating, transportJobStatus, children }: {
  offer: { id: string; status?: string; amount_zar: number; estimated_arrival_minutes: number | null; message: string | null };
  profile?: CustomerOfferProfile;
  rating?: { average: number | null; review_count: number };
  transportJobStatus?: string;
  children?: ReactNode;
}) {
  const { included, extras } = splitOfferDetails(offer.message);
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
      <div><dt>Offer price</dt><dd>R{offer.amount_zar.toLocaleString("en-ZA")}</dd></div>
      <div><dt>Estimated arrival</dt><dd>{arrivalLabel(offer.estimated_arrival_minutes)}</dd></div>
    </dl>
    <div className="review-row">
      <small>WHAT’S INCLUDED</small>
      <p style={{ whiteSpace: "pre-wrap" }}>{included || "No details provided about what’s included."}</p>
    </div>
    {extras && <div className="review-row">
      <small>EXTRA CHARGES OR EXCLUSIONS</small>
      <p style={{ whiteSpace: "pre-wrap" }}>{extras}</p>
    </div>}
    {transportJobStatus && <TransportOfferVehicle key={`${offer.id}-${transportJobStatus}-${offer.status ?? ""}`}
      offerId={offer.id} revision={JSON.stringify([offer.amount_zar, offer.message, offer.estimated_arrival_minutes])} />}
    {children}
  </article>;
}
