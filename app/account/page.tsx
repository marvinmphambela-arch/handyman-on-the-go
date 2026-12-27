import { transportServices } from "@/lib/transport-services";
import InstallHgo from "@/components/install-hgo";
import BusinessWorkspace, { type CustomerBusiness } from "./business-workspace";
import JobRequirements, { type JobRequirements as Requirements } from "@/components/job-requirements";
import Link from "next/link";
import HandymanProfilePhoto from "@/components/handyman-profile-photo";
import CustomerOfferCard, { type CustomerOfferProfile } from "@/components/customer-offer-card";
import { redirect } from "next/navigation";
import { businessWorkspaceEnabled } from "@/lib/business-workspace";
import { createClient } from "@/lib/supabase/server";
import RealtimeRefresh from "@/components/realtime-refresh";
import CancelOpenRequestButton from "@/components/cancel-open-request-button";
import AcceptOfferButton from "@/components/accept-offer-button";
import CustomerCounterOffer from "@/components/customer-counter-offer";
import DeclineOfferButton from "@/components/decline-offer-button";
import StartWorkButton from "@/components/start-work-button";
import CancelBookingButton from "@/components/cancel-booking-button";
import FindReplacementHandyman from "@/components/find-replacement-handyman";
import StatusBadge from "@/components/status-badge";
import ConfirmJobCompletionButton from "@/components/confirm-job-completion-button";
import SharedNotificationCenter from "@/components/shared-notification-center";
import ProfilePhotoSettings from "@/app/handyman/profile-photo-settings";
import CustomerProfileForm from "./customer-profile-form";

type Offer = {
  id: string;
  amount_zar: number;
  message: string | null;
  estimated_arrival_minutes: number | null;
  status: string;
  created_at: string;
};

type Job = Requirements & {
  customer_business_id: string | null;
  id: string;
  title: string;
  description: string;
  suburb: string | null;
  city: string;
  urgency: string;
  status: string;
  safety_review_pending: boolean;
  payment_method: "platform" | "direct_eft" | null;
  handyman_en_route_at: string | null;
  handyman_arrived_at: string | null;
  cancellation_reason: string | null;
  cancellation_compensation_zar: number | null;
  replacement_handyman_decision: string;
  created_at: string;
  service_categories: { name: string } | { name: string }[] | null;
  customer_offer_zar: number | null;
  job_offers: Offer[];
};

function visibleBookingStatus(job: Job) {
  return job.safety_review_pending ? "under_review" : job.status;
}

export default async function AccountPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const emailVerified = Boolean(user.email_confirmed_at);

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, phone, role")
    .eq("id", user.id)
    .maybeSingle();

  const { data: coordinator } = await supabase.rpc("is_hgo_support_coordinator");
  if (coordinator === true && profile?.role !== "admin") redirect("/support");

  if (profile?.role === "handyman") redirect("/handyman");
  if (profile?.role === "admin") redirect("/admin");

  const { data, error } = await supabase
    .from("jobs")
    .select("id, title, description, customer_business_id, site_type, crew_size, additional_skills, suburb, city, urgency, status, payment_method, safety_review_pending, handyman_en_route_at, handyman_arrived_at, cancellation_reason, cancellation_compensation_zar, replacement_handyman_decision, created_at, customer_offer_zar, service_categories(name), job_offers(id, amount_zar, message, estimated_arrival_minutes, status, created_at)")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[customer-dashboard] Failed to load customer jobs", {
      userId: user.id,
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
  }

  const jobs = (data ?? []) as Job[];
  const { data: business, error: businessError } = businessWorkspaceEnabled
    ? await supabase.from("customer_businesses").select("id, name, billing_email, billing_address").eq("owner_id", user.id).maybeSingle()
    : { data: null, error: null };
  const jobsWithOffers = jobs.filter(job => job.job_offers?.length).map(job => job.id);
  const offerIds = jobs.flatMap(job => (job.job_offers ?? []).map(offer => offer.id));
  const confirmedJobIds = jobs.filter(job => job.status === "confirmed").map(job => job.id);
  const [{ data: offerProfiles }, { data: bookingAddresses, error: bookingAddressError }, { data: summaries }, { data: counters }] = await Promise.all([
    jobsWithOffers.length
      ? supabase.rpc("get_customer_offer_details", { p_job_ids: jobsWithOffers })
      : { data: [] },
    confirmedJobIds.length
      ? supabase.rpc("get_private_job_details", { p_job_ids: confirmedJobIds })
      : { data: [], error: null },
    offerIds.length ? supabase.rpc("get_offer_review_summaries", { p_offer_ids: offerIds }) : { data: [] },
    offerIds.length ? supabase.from("job_offer_customer_counters").select("offer_id, amount_zar").in("offer_id", offerIds) : { data: [] }
  ]);
  const counterByOffer = new Map(((counters ?? []) as { offer_id: string; amount_zar: number }[])
    .map(counter => [counter.offer_id, counter.amount_zar] as const));
  const addressByJob = new Map(
    ((bookingAddresses ?? []) as { job_id: string; street_address: string | null; private_site_notes: string | null }[]).map(row => [row.job_id, row] as const)
  );
  const ratingsByOffer = new Map(((summaries ?? []) as { offer_id: string; average: number | null; review_count: number }[])
    .map(rating => [rating.offer_id, rating] as const));
  const profilesByOffer = new Map(
    ((offerProfiles ?? []) as (CustomerOfferProfile & { offer_id: string })[])
      .map(profile => [profile.offer_id, profile] as const)
  );

  return <main className="request-page">
    <RealtimeRefresh />
    <header className="request-nav"><div className="container request-nav-inner dashboard-nav">
      <Link className="brand" href="/"><span className="brand-mark" aria-hidden="true" /><span className="brand-name">Handyman <span className="brand-accent">On The Go</span><sup>™</sup></span></Link>
      <div className="dashboard-nav-actions">
        <InstallHgo className="btn btn-outline-dark" />
        {businessWorkspaceEnabled && <a href="#business-workspace" className="btn btn-outline-dark">Business workspace</a>}
        <Link href="/request" className="btn btn-orange">Post a job</Link>
        <Link href="/support" className="btn btn-navy dashboard-help">Get help</Link>
      </div>
    </div></header>
    <div className="container request-shell">
      <div className="request-heading"><div className="eyebrow">CUSTOMER DASHBOARD</div><h1>Welcome{profile?.full_name ? `, ${profile.full_name}` : ""}.</h1><p>Compare handyman offers and choose the one that works best for you.</p><p className="form-hint">Email verification: <strong>{emailVerified ? "Verified" : "Not verified"}</strong></p></div>
      <SharedNotificationCenter role="customer" />
      <div className="section-heading"><div><div className="eyebrow">YOUR HOME SERVICES</div><h2>My job requests</h2></div><Link href="/request" className="btn btn-orange">Post another job</Link></div>
      {error && <section className="request-card"><h2>We couldn't load your requests.</h2><p>Please refresh the page. If this continues, contact support.</p></section>}
      {!error && jobs.length === 0 && <section className="request-card completion"><h2>No job requests yet.</h2><p>When you post a home service request, it will appear here with any offers from handymen.</p><Link href="/request" className="btn btn-orange">Post your first job</Link></section>}
      {!error && jobs.length > 0 && (() => {
        const groups = [
          { title: "Bookings under review", description: "Bookings paused while HGO reviews a concern.", statuses: ["under_review"] },
          { title: "Open requests", description: "Review handyman offers and compare prices.", statuses: ["open"] },
          { title: "Confirmed bookings", description: "View confirmed booking details and available actions.", statuses: ["confirmed"] },
          { title: "Jobs in progress", description: "Follow active work and confirm completion when ready.", statuses: ["in_progress"] },
          { title: "Completed & cancelled", description: "Your previous jobs and booking history.", statuses: ["completed", "cancelled"] },
        ];
        return <div className="customer-job-groups">{groups.map(group => {
          const groupJobs = jobs.filter(job => group.statuses.includes(visibleBookingStatus(job)));
          if (groupJobs.length === 0) return null;
          return <details className="customer-job-group" key={group.title} open={group.statuses.includes("open") || group.statuses.includes("under_review")}>
            <summary className="customer-group-summary">
              <span className="customer-group-copy"><strong>{group.title}</strong><small>{group.description}</small></span>
              <span className="customer-group-count">{groupJobs.length}</span>
              <span className="customer-group-chevron" aria-hidden="true">⌄</span>
            </summary>
            <div className="customer-group-content">{groupJobs.map(job => {
              const category = Array.isArray(job.service_categories) ? job.service_categories[0]?.name : job.service_categories?.name;
              const offers = job.job_offers ?? [];
              const acceptedOffer = offers.find(offer => offer.status === "accepted");
              const visibleOffers = acceptedOffer ? [acceptedOffer] : offers;
              const bookedHandyman = acceptedOffer ? profilesByOffer.get(acceptedOffer.id) : undefined;
              const bookedHandymanName = bookedHandyman?.handyman_name?.trim();
              const canChoose = job.status === "open" && !job.safety_review_pending && !acceptedOffer;
              return <article className="request-card customer-job-card" id={`job-${job.id}`} tabIndex={-1} key={job.id}>
                <div className="customer-job-topline"><div className="eyebrow">{category ?? "Home service"}</div><StatusBadge status={visibleBookingStatus(job)} /></div>
                <h3 className="customer-job-title">{job.title}</h3>
                {job.status === "confirmed" && <div className="customer-job-provider">
                  <HandymanProfilePhoto key={bookedHandyman?.photo_path ?? ""} path={bookedHandyman?.photo_path} preview />
                  <span>{bookedHandymanName ? <>Booked with <strong>{bookedHandymanName}</strong></> : "Handyman name unavailable"}</span>
                </div>}
                <JobRequirements job={job} />
                <div className={`payment-method-badge ${job.payment_method === "platform" ? "payment-method-platform" : "payment-method-direct"}`}><span className="payment-method-icon" aria-hidden="true">{job.payment_method === "platform" ? "💳" : "🤝"}</span><span>{job.payment_method === "platform" ? "Platform Payment" : job.payment_method === "direct_eft" ? "Direct payment" : "Payment method not recorded"}</span></div>
                <p className="customer-job-location">{job.suburb ? job.suburb + ", " : ""}{job.city} · {job.urgency}</p>
                {job.safety_review_pending && <p className="privacy-note">This booking is paused. Only HGO support can resume or cancel it while it is under review.</p>}
                <details className="customer-job-details">
                  <summary>{job.safety_review_pending ? "View booking details" : "View job details and actions"}</summary>
                  <div className="customer-job-detail-content">
                    <p>{job.description}</p>
                    {typeof job.customer_offer_zar === "number" && job.customer_offer_zar > 0 && <p>Your proposed price: <strong>R{job.customer_offer_zar.toLocaleString("en-ZA")}</strong></p>}
                    <div className="section-heading"><div><h3>{acceptedOffer ? "Selected offer" : `Compare offers (${visibleOffers.length})`}</h3></div></div>
                    {visibleOffers.length === 0 ? <p className="privacy-note">No offers yet. New offers will appear here when handymen respond.</p> :
                      <div className="job-list">{visibleOffers.map(offer => <CustomerOfferCard key={offer.id} offer={offer} profile={profilesByOffer.get(offer.id)} rating={ratingsByOffer.get(offer.id)}
                        transportJobStatus={transportServices.includes(category ?? "") ? job.status : undefined}>
                        <div className="review-row"><small>OFFER STATUS</small><b className="capitalize">{offer.status}</b></div>
                        {offer.status === "accepted" && !job.safety_review_pending && <p className="success-note">This offer is accepted. Your booking is confirmed.</p>}
                        {canChoose && (offer.status === "pending" || offer.status === "countered") && <div className="offer-decision-actions"><AcceptOfferButton offerId={offer.id} amountZar={offer.amount_zar} /><DeclineOfferButton offerId={offer.id} /><CustomerCounterOffer key={`${offer.id}-${offer.amount_zar}`} offerId={offer.id} offerAmount={offer.amount_zar} currentCounter={counterByOffer.get(offer.id)} /></div>}
                      </CustomerOfferCard>)}</div>}
                    <div className="button-row customer-job-actions">
                      {canChoose && <CancelOpenRequestButton jobId={job.id} />}
                      {!job.safety_review_pending && (job.status === "confirmed" || job.status === "in_progress") &&
                        <Link href={`/support?safety=${job.id}`} className="btn btn-safety">Safety concern</Link>}
                      <Link href={`/support?job=${job.id}`} className="btn btn-navy customer-job-help">Get help with this booking</Link>
                    </div>
                    {job.status === "confirmed" && !job.safety_review_pending && <><p className="success-note">Your booking is confirmed.</p><div className="review-summary"><div className="review-row"><small>YOUR JOB ADDRESS</small><b>{bookingAddressError ? "Couldn’t load the job address." : addressByJob.get(job.id)?.street_address || "No street address was supplied."}</b>{addressByJob.get(job.id)?.private_site_notes && <p style={{ whiteSpace: "pre-wrap" }}>{addressByJob.get(job.id)?.private_site_notes}</p>}</div></div><p className="privacy-note">You may cancel before work starts. Travel compensation may apply once five minutes have passed after the handyman marks themselves as on the way. You can review the amount before confirming.</p>{job.handyman_en_route_at && <p className="success-note">The handyman marked themselves as on the way at {new Date(job.handyman_en_route_at).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })}.</p>}{job.handyman_arrived_at && <><p className="success-note">Your handyman says they’ve arrived. Confirm once they’re with you and ready to start.</p><StartWorkButton jobId={job.id} customer /></>}<CancelBookingButton jobId={job.id} /></>}
                    {job.status === "in_progress" && !job.safety_review_pending && <><p className="success-note">This job is in progress. You can confirm completion after the work is finished and paid for.</p><ConfirmJobCompletionButton jobId={job.id} paymentMethod={job.payment_method ?? "platform"} /><CancelBookingButton jobId={job.id} inProgress /></>}
                    {job.status === "completed" && <><p className="success-note">This job has been marked completed.</p><div className="button-row"><Link href={`/account/receipt/${job.id}`} className="btn btn-orange">View service receipt</Link><Link href={`/account/rating/${job.id}`} className="btn btn-outline-dark">Rate this job</Link></div></>}
                    {job.status === "cancelled" && <><p className="privacy-note">This job has been cancelled. It remains in your job history.</p>{job.cancellation_reason && <p>Cancellation reason: {job.cancellation_reason}</p>}{(job.cancellation_compensation_zar ?? 0) > 0 && <p className="success-note">R{job.cancellation_compensation_zar} travel compensation has been recorded for the handyman. Payment collection is not yet automated.</p>}{job.replacement_handyman_decision === "not_offered" && <FindReplacementHandyman jobId={job.id} />}{job.replacement_handyman_decision === "accepted" && <p className="success-note">You asked us to find another handyman. This same request is open for new offers.</p>}{job.replacement_handyman_decision === "declined" && <p className="privacy-note">This request is closed.</p>}</>}
                    {job.status !== "open" && job.status !== "confirmed" && job.status !== "in_progress" && job.status !== "completed" && <p className="privacy-note">This job is no longer accepting offers.</p>}
                  </div>
                </details>
              </article>;
            })}</div>
          </details>;
        })}</div>;
      })()}
      {businessWorkspaceEnabled && (businessError ? <p className="form-hint">The business workspace couldn’t be loaded.</p>
        : <BusinessWorkspace business={business as CustomerBusiness | null}
            jobs={business ? jobs.filter(job => job.customer_business_id === business.id) : []} />)}
      <ProfilePhotoSettings customerId={user.id} />
      <CustomerProfileForm fullName={profile?.full_name ?? ""} phone={profile?.phone ?? ""} email={user.email ?? ""} />
    </div>
  </main>;
}
