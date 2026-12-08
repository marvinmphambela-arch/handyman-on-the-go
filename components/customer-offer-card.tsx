import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import HandymanProfilePhoto from "./handyman-profile-photo";
import { arrivalLabel } from "@/lib/arrival-label";

export type CustomerOfferProfile = {
  handyman_name: string | null;
  identity_verified: boolean | null;
  photo_path?: string | null;
};

export default function CustomerOfferCard({ offer, profile, children }: {
  offer: { amount_zar: number; estimated_arrival_minutes: number | null; message: string | null };
  profile?: CustomerOfferProfile;
  children?: ReactNode;
}) {
  return <article className="review-summary">
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <HandymanProfilePhoto key={profile?.photo_path ?? ""} path={profile?.photo_path} preview />
      <div>
    <h4>{profile?.handyman_name || "Handyman offer"}</h4>
    {profile?.identity_verified && <p className="form-hint"><ShieldCheck size={15} aria-hidden="true" /> Identity verified</p>}
      </div>
    </div>
    <div className="review-row"><small>OFFER PRICE</small><b>R{offer.amount_zar.toLocaleString("en-ZA")}</b></div>
    <div className="review-row"><small>ESTIMATED ARRIVAL</small><b>{arrivalLabel(offer.estimated_arrival_minutes)}</b></div>
    <div className="review-row">
      <small>QUOTE DETAILS</small>
      <p style={{ whiteSpace: "pre-wrap" }}>{offer.message?.trim() || "No details provided about what’s included."}</p>
    </div>
    {children}
  </article>;
}
