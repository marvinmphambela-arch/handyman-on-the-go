import TransportVehicleForm, { type VehicleProfile } from "./transport-vehicle-form";
import { transportServices } from "@/lib/transport-services";
import InstallHgo from "@/components/install-hgo";
import JobRequirements, { type JobRequirements as Requirements } from "@/components/job-requirements";
import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { liveBookingPayoutsEnabled } from "@/lib/paystack/live-booking-config";
import ProfilePhotoSettings from "./profile-photo-settings";
import HandymanReferrals, { type ReferralDashboard } from "./referrals";
import HandymanProfileForm from "./profile-form";
import MarketingPreferenceForm, { type MarketingPreference } from "./marketing-preference";
import HandymanOfferForm from "./offer-form";
import MarkEnRouteButton from "@/components/mark-en-route-button";
import StartWorkButton from "@/components/start-work-button";
import RealtimeRefresh from "@/components/realtime-refresh";
import StatusBadge from "@/components/status-badge";
import HandymanDashboardTabs from "@/components/handyman-dashboard-tabs";
import AccessWalletTopup from "@/components/access-wallet-topup";
import HandymanBankAccountForm from "./bank-account-form";
import JobRadarSearch from "@/components/job-radar-search";
import InstantWithdrawal from "./instant-withdrawal";
import SharedNotificationCenter from "@/components/shared-notification-center";
import JobPhotoGallery from "@/components/job-photo-gallery";
import HandymanProfilePhoto from "@/components/handyman-profile-photo";
import BookingChatLink from "@/components/booking-chat-link";
import type { BookingChatSummary } from "@/lib/booking-chat";

type DashboardJob = Requirements & {
  id: string;
  title: string;
  description: string;
  suburb: string | null;
  city: string;
  province: string | null;
  urgency: string;
  payment_method: string | null;
  created_at: string;
  service_categories: { name: string } | { name: string }[] | null;
  photoUrls?: string[];
};

type ActiveBooking = Requirements & {
  safety_review_pending: boolean;
  id: string;
  title: string;
  description: string;
  suburb: string | null;
  city: string;
  urgency: string;
  status: string;
  payment_method: string | null;
  handyman_en_route_at: string | null;
  handyman_arrived_at: string | null;
  created_at: string;
};

type WalletTransaction = {
  id: string;
  transaction_type: string;
  direction: string;
  amount_zar: number;
  status: string;
  description: string | null;
  created_at: string;
};

type EarningsRecord = {
  id: string;
  job_id: string;
  labour_amount_zar: number;
  commission_total_zar: number;
  commission_wallet_amount_zar: number;
  commission_shortfall_zar: number;
  commission_carryforward_deducted_zar: number;
  commission_amount_zar: number;
  net_earnings_zar: number;
  payment_method: string;
  status: string;
  completed_at: string;
};

type PayoutRecord = {
  id: string;
  payout_type: string;
  gross_amount_zar: number;
  fee_amount_zar: number;
  net_amount_zar: number;
  status: string;
  requested_at: string;
};

type HandymanNotification = {
  id: string;
  title: string;
  message: string;
  job_title: string | null;
  service_name: string | null;
  cancellation_reason: string | null;
  compensation_zar: number | null;
  created_at: string;
};

export default async function HandymanDashboard({ searchParams }: {
  searchParams: Promise<{ vehicle?: string }>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const emailVerified = Boolean(user.email_confirmed_at);

  const [{ data: profile }, { data: referralDashboard }, { data: marketingPreference }] = await Promise.all([
    supabase.from("profiles")
      .select("full_name, role, phone, services, service_areas, years_experience, bio, available, verification_status")
      .eq("id", user.id)
      .maybeSingle(),
    supabase.rpc("handyman_referral_dashboard").abortSignal(AbortSignal.timeout(3000)),
    supabase.rpc("get_handyman_marketing_preference").abortSignal(AbortSignal.timeout(3000))
  ]);

  if (profile?.role !== "handyman") redirect("/account");

  const showLiveBalance = liveBookingPayoutsEnabled();
  const [opportunitiesResult, rejectedOffersResult, bookingsResult, notificationsResult, walletResult, walletTransactionsResult, earningsResult, payoutsResult, carryforwardsResult, earningsSummaryResult, profilePhotoResult, launchCreditResult, liveBalanceResult] = await Promise.all([
    supabase.from("jobs")
      .select("id, title, description, site_type, crew_size, additional_skills, suburb, city, province, urgency, payment_method, created_at, service_categories(name)")
      .eq("status", "open")
      .order("created_at", { ascending: false }),
    supabase.from("job_offers")
      .select("job_id")
      .eq("handyman_id", user.id)
      .eq("status", "rejected"),
    supabase.from("jobs")
      .select("id, title, description, site_type, crew_size, additional_skills, suburb, city, urgency, status, payment_method, safety_review_pending, handyman_en_route_at, handyman_arrived_at, created_at")
      .in("status", ["confirmed", "in_progress"])
      .order("created_at", { ascending: false }),
    supabase.from("handyman_notifications")
      .select("id, title, message, job_title, service_name, cancellation_reason, compensation_zar, created_at")
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("handyman_access_wallets").select("balance_zar").eq("handyman_id", user.id).maybeSingle(),
    supabase.from("handyman_access_wallet_transactions").select("id, transaction_type, direction, amount_zar, status, description, created_at").eq("handyman_id", user.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("handyman_earnings").select("id, job_id, labour_amount_zar, commission_total_zar, commission_wallet_amount_zar, commission_shortfall_zar, commission_carryforward_deducted_zar, commission_amount_zar, net_earnings_zar, payment_method, status, completed_at").eq("handyman_id", user.id).order("completed_at", { ascending: false }).limit(20),
    supabase.from("handyman_payout_requests").select("id, payout_type, gross_amount_zar, fee_amount_zar, net_amount_zar, status, requested_at").eq("handyman_id", user.id).order("requested_at", { ascending: false }).limit(10),
    supabase.from("handyman_commission_carryforwards").select("remaining_amount_zar").eq("handyman_id", user.id).gt("remaining_amount_zar", 0),
    supabase.rpc("get_handyman_earnings_summary", { p_handyman_id: user.id }),
    supabase.storage.from("handyman-profile-photos").list(user.id, { search: "profile" }),
    supabase.from("handyman_launch_credit_awards").select("granted_at, spent_zar").eq("handyman_id", user.id).maybeSingle(),
    showLiveBalance ? createAdminClient().rpc("get_live_booking_withdrawable_zar", { p_handyman_id: user.id }) : null
  ]);

  const launchCredit = launchCreditResult.data;
  const hasProfilePhoto = profilePhotoResult.error ? null
    : (profilePhotoResult.data ?? []).some(photo => photo.name === "profile" && photo.id !== null);

  const rejectedJobIds = [...new Set((rejectedOffersResult.data ?? []).map(offer => offer.job_id))];
  const rejectedJobsResult = rejectedJobIds.length > 0
    ? await supabase.from("jobs")
        .select("id, title, description, site_type, crew_size, additional_skills, suburb, city, province, urgency, created_at, service_categories(name)")
        .in("id", rejectedJobIds)
        .order("created_at", { ascending: false })
    : { data: [] as DashboardJob[] };
  const rejectedJobs = (rejectedJobsResult.data ?? []) as DashboardJob[];
  const opportunities = (opportunitiesResult.data ?? []) as DashboardJob[];
  const opportunityIds = opportunities.map(job => job.id);
  const photoUrlsByJob = new Map<string, string[]>();
  if (opportunityIds.length > 0) {
    const { data: photoRecords } = await supabase
      .from("job_photos")
      .select("job_id, storage_path")
      .in("job_id", opportunityIds)
      .order("created_at", { ascending: true });
    for (const photo of photoRecords ?? []) {
      const { data: signedPhoto } = await supabase.storage
        .from("job-photos")
        .createSignedUrl(photo.storage_path, 60 * 60);
      if (signedPhoto?.signedUrl) {
        photoUrlsByJob.set(photo.job_id, [...(photoUrlsByJob.get(photo.job_id) ?? []), signedPhoto.signedUrl]);
      }
    }
  }
  for (const job of opportunities) {
    job.photoUrls = photoUrlsByJob.get(job.id) ?? [];
  }
  const bookings = (bookingsResult.data ?? []) as ActiveBooking[];
  const [{ data: bookingAddresses, error: bookingAddressError }, customerProfiles, { data: chats }] = await Promise.all([
    bookings.length
      ? supabase.rpc("get_private_job_details", { p_job_ids: bookings.map(booking => booking.id) })
      : { data: [], error: null },
    Promise.all(bookings.map(async booking => {
      const { data } = await supabase.rpc("get_booking_review_profile", {
        p_role: "customer", p_context_id: booking.id,
      });
      return [booking.id, data as { name: string | null; average: number | null; count: number; photo_path: string | null } | null] as const;
    })),
    bookings.length ? supabase.rpc("list_booking_chats") : { data: [] },
  ]);
  const chatByJob = new Map(((chats ?? []) as BookingChatSummary[]).map(chat => [chat.job_id, chat]));
  const customerByBooking = new Map(customerProfiles);
  const addressByJob = new Map(
    ((bookingAddresses ?? []) as { job_id: string; street_address: string | null; private_site_notes: string | null }[]).map(row => [row.job_id, row] as const)
  );
  const notifications = (notificationsResult.data ?? []) as HandymanNotification[];
  const accessWalletBalance = walletResult.data?.balance_zar ?? 0;
  const walletTransactions = (walletTransactionsResult.data ?? []) as WalletTransaction[];
  const earnings = (earningsResult.data ?? []) as EarningsRecord[];
  const payouts = (payoutsResult.data ?? []) as PayoutRecord[];
  const outstandingCommission = (carryforwardsResult.data ?? []).reduce((sum, item) => sum + Number(item.remaining_amount_zar || 0), 0);
  const earningsSummary = (earningsSummaryResult.data ?? {}) as {
    platform_held_zar?: number; platform_available_zar?: number; platform_paid_zar?: number; direct_payment_zar?: number;
    week_total_zar?: number; week_platform_zar?: number; week_direct_zar?: number;
    daily?: { day: string; total_zar: number; platform_zar: number; direct_zar: number }[];
  };
  const platformHeldEarnings = Number(showLiveBalance ? liveBalanceResult?.data ?? 0 : earningsSummary.platform_available_zar ?? 0);
  const instantEligibleEarnings = platformHeldEarnings;
  const paidEarnings = Number(earningsSummary.platform_paid_zar ?? 0);
  const directEftEarnings = Number(earningsSummary.direct_payment_zar ?? 0);
  const weeklyDaily = earningsSummary.daily ?? [];
  const weeklyMax = Math.max(1, ...weeklyDaily.map(day => Number(day.total_zar || 0)));

  const requestsVehicleForm = (await searchParams).vehicle === "setup";
  const offersTransport = profile.services?.some((service: string) => transportServices.includes(service)) === true;
  const { data: vehicle, error: vehicleError } = offersTransport
    ? await supabase.from("transport_vehicle_profiles").select("vehicle_type, make_model, payload_kg, crew_size, registration, photo_paths")
      .eq("handyman_id", user.id).maybeSingle()
    : { data: null, error: null };

  return <main className="request-page handyman-workspace">
    <RealtimeRefresh />
    <header className="request-nav"><div className="container request-nav-inner dashboard-nav">
      <Link className="brand" href="/"><span className="brand-mark" aria-hidden="true" /><span className="brand-name">Handyman <span className="brand-accent">On The Go</span><sup>™</sup></span></Link>
      <div className="dashboard-nav-actions">
        <InstallHgo className="btn btn-outline-dark" />
        <Link href="/support" className="btn btn-outline-dark">Get help</Link>
      </div>
    </div></header>
    <div className="container request-shell">
      <HandymanDashboardTabs
        home={<>
<div className="request-heading" id="dashboard-home">
        <div className="eyebrow">HANDYMAN WORKSPACE</div>
        <h1>Your handyman dashboard.</h1>
        <p>See new opportunities, active bookings and important updates in one place.</p>
        <p className="form-hint">Email verification: <strong>{emailVerified ? "Verified" : "Not verified"}</strong></p>
        <SharedNotificationCenter role="handyman" />
      </div>

      <JobRadarSearch
        verificationStatus={profile.verification_status ?? "pending"}
        hasWorkProfile={Boolean(profile.services?.length && profile.service_areas?.length)}
        available={Boolean(profile.available)}
        opportunitiesCount={opportunities.length}
      />
<div className="section-heading handyman-work-heading" id="new-jobs"><div><div className="eyebrow">AVAILABLE WORK</div><h2>New opportunities ({opportunities.length})</h2></div></div>
      {!profile.available && <section className="request-card"><h3>You are marked unavailable.</h3><p>Switch on your availability below to receive matching job opportunities.</p></section>}
      {profile.verification_status === "approved" && profile.available && opportunities.length === 0 && <section className="request-card"><p className="privacy-note">No matching open jobs right now. New requests will appear here automatically.</p></section>}
      {profile.available && opportunities.length > 0 && <div className="job-list">{opportunities.map(job => {
        const category = Array.isArray(job.service_categories) ? job.service_categories[0]?.name : job.service_categories?.name;
        return <article className="request-card" key={job.id}>
          <div className="eyebrow">{category ?? "Home service"} · <span className="capitalize">{job.urgency}</span></div>
          <h3>{job.title}</h3>
          <JobRequirements job={job} />
          <div className={`payment-method-badge ${job.payment_method === "platform" ? "payment-method-platform" : "payment-method-direct"}`}><span className="payment-method-icon" aria-hidden="true">{job.payment_method === "platform" ? "💳" : "🤝"}</span><span>{job.payment_method === "platform" ? "Platform Payment" : "Direct payment"}</span></div><p>{job.description}</p>
          {job.photoUrls && job.photoUrls.length > 0 && <JobPhotoGallery photos={job.photoUrls} />}
          <p className="form-hint">{job.suburb ? job.suburb + ", " : ""}{job.city}</p>
          <p className="privacy-note">Customer contact details and exact street address are hidden to protect privacy.</p>
          <HandymanOfferForm hasProfilePhoto={hasProfilePhoto} jobId={job.id} service={category ?? ""} city={job.city} suburb={job.suburb} urgency={job.urgency} province={job.province} crewSize={job.crew_size} />
        </article>;
      })}</div>}
        </>}
        bookings={<>
<div className="section-heading handyman-work-heading" id="my-bookings"><div><div className="eyebrow">YOUR WORK</div><h2>Active bookings ({bookings.length})</h2></div></div>
      {bookings.length === 0 ? <section className="request-card"><p className="privacy-note">No active bookings yet. When a customer accepts your offer, the booking will appear here automatically.</p></section> :
        <div className="job-list">{bookings.map(booking => {
          const customer = customerByBooking.get(booking.id);
          const chat = chatByJob.get(booking.id);
          return <article className="request-card" id={`booking-${booking.id}`} key={booking.id}>
          <div className="handyman-booking-status"><StatusBadge status={booking.safety_review_pending ? "under_review" : booking.status} /><span className="capitalize">{booking.urgency}</span></div>
          <h3>{booking.title}</h3><div className={`payment-method-badge ${booking.payment_method === "platform" ? "payment-method-platform" : "payment-method-direct"}`}><span className="payment-method-icon" aria-hidden="true">{booking.payment_method === "platform" ? "💳" : "🤝"}</span><span>{booking.payment_method === "platform" ? "Platform Payment" : booking.payment_method === "direct_eft" ? "Direct payment" : "Payment method not recorded"}</span></div><p>{booking.description}</p>
          <JobRequirements job={booking} />
          <div className="review-summary handyman-booking-address">
            <header className="customer-offer-provider">
              <HandymanProfilePhoto key={customer?.photo_path ?? ""} path={customer?.photo_path} customer preview />
              <div>
                <h4><Link href={`/reviews/customer/${booking.id}`}>{customer?.name || "Customer profile"}</Link></h4>
                {customer && <p>{customer.average === null ? "No reviews yet" : `★ ${customer.average.toFixed(1)} · ${customer.count} ${customer.count === 1 ? "review" : "reviews"}`}</p>}
              </div>
            </header>
            <div className="review-row"><small>EXACT JOB ADDRESS</small><b>{bookingAddressError ? "Couldn’t load the job address." : addressByJob.get(booking.id)?.street_address || "The customer has not supplied a street address."}</b>{addressByJob.get(booking.id)?.private_site_notes && <p style={{ whiteSpace: "pre-wrap" }}>{addressByJob.get(booking.id)?.private_site_notes}</p>}</div>
            <div className="review-row"><small>AREA</small><b>{booking.suburb ? booking.suburb + ", " : ""}{booking.city}</b></div>
          </div>
          <div className="button-row customer-job-actions">
            {chat && <BookingChatLink chat={chat} label="Message customer" />}
            {!booking.safety_review_pending && <Link href={`/support?safety=${booking.id}`} className="btn btn-safety">Safety concern</Link>}
            <Link href={`/support?job=${booking.id}`} className="btn btn-navy">Get help</Link>
          </div>
          <p className="privacy-note">This address is visible only because your offer was accepted for this booking. Keep it private.</p>
          {booking.safety_review_pending ? <p className="privacy-note">This booking is paused. Only HGO support can resume or cancel it.</p>
            : booking.status === "in_progress" ? <p className="success-note">Work is marked as in progress.</p> : booking.handyman_en_route_at ? <><p className="success-note">You marked yourself as on the way at {new Date(booking.handyman_en_route_at).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })}.</p>{booking.handyman_arrived_at ? <p className="success-note">Waiting for the customer to confirm your arrival.</p> : <StartWorkButton jobId={booking.id} />}</> : <MarkEnRouteButton jobId={booking.id} />}
        </article>;
        })}</div>}
      <section className="handyman-previous-offers" aria-labelledby="previous-offers-heading">
        <h2 className="handyman-work-heading" id="previous-offers-heading">Previous offers ({rejectedJobs.length})</h2>
      {rejectedJobs.length === 0 ? <section className="request-card"><p className="privacy-note">Jobs you decline will be listed here for your reference.</p></section> :
        <div className="job-list">{rejectedJobs.map(job => {
          const category = Array.isArray(job.service_categories) ? job.service_categories[0]?.name : job.service_categories?.name;
          return <article className="request-card" key={job.id}>
            <div className="eyebrow"><StatusBadge status="rejected" /> · {category ?? "Home service"}</div>
            <h3>{job.title}</h3><p>{job.description}</p>
            <p className="form-hint">{job.suburb ? job.suburb + ", " : ""}{job.city}</p>
            <p className="privacy-note">Your previous offer was declined. If the job is still open, it also appears under New opportunities, where you can revise and resubmit your offer.</p>
          </article>;
        })}</div>}
      </section>
        </>}
        cancellations={<>
<div className="section-heading" id="cancellations"><h2>Cancellation updates ({notifications.length})</h2></div>
      {notifications.length === 0 ? <section className="request-card"><p className="privacy-note">No cancellation updates yet. They’ll appear here when a booking is cancelled.</p></section> :
        <div className="job-list">{notifications.map(notification => <article className="request-card" key={notification.id}>
          <div className="eyebrow">{new Date(notification.created_at).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })}</div>
          <h3>{notification.title}</h3><p>{notification.message}</p>
          <div className="review-summary">
            <div className="review-row"><small>JOB</small><b>{notification.job_title || "Job details unavailable"}</b></div>
            <div className="review-row"><small>SERVICE</small><b>{notification.service_name || "Not recorded"}</b></div>
            <div className="review-row"><small>CUSTOMER'S REASON</small><b>{notification.cancellation_reason || "No reason was recorded."}</b></div>
            <div className="review-row"><small>CALLOUT CANCELLATION FEE RECORDED</small><b>{notification.compensation_zar && notification.compensation_zar > 0 ? `R${notification.compensation_zar.toLocaleString("en-ZA")}` : "R0 — none recorded"}</b></div>
          </div>
          <p className="privacy-note">The customer's exact street address is not shown in cancellation notices.</p>
        </article>)}</div>}
        </>}
        earnings={<>
<div className="section-heading"><div><div className="eyebrow">YOUR MONEY</div><h2>Earnings</h2></div></div>
<section className="request-card earnings-week-card">
  <div className="eyebrow">THIS WEEK · MONDAY TO SUNDAY</div>
  <h2>R{Number(earningsSummary.week_total_zar ?? 0).toLocaleString("en-ZA")}</h2>
  <div className="earnings-week-split">
    <div><small>PLATFORM</small><b>R{Number(earningsSummary.week_platform_zar ?? 0).toLocaleString("en-ZA")}</b></div>
    <div><small>DIRECT</small><b>R{Number(earningsSummary.week_direct_zar ?? 0).toLocaleString("en-ZA")}</b></div>
  </div>
  <div className="earnings-chart">
    {weeklyDaily.map((day, index) => <div className="earnings-chart-day" key={day.day}>
      <small>R{Math.round(Number(day.total_zar || 0)).toLocaleString("en-ZA")}</small>
      <div title={`R${Number(day.total_zar || 0).toLocaleString("en-ZA")}`} className="earnings-chart-track"><span style={{height:`${Math.max(4,Number(day.total_zar || 0)/weeklyMax*72)}px`}} /></div>
      <small>{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][index]}</small>
    </div>)}
  </div>
  <details className="earnings-details earnings-daily-details">
    <summary>Daily breakdown</summary>
    {weeklyDaily.map(day => <div className="earnings-compact-row" key={day.day}>
      <span>{new Date(day.day).toLocaleDateString("en-ZA", { weekday:"short", day:"numeric", month:"short", timeZone:"Africa/Johannesburg" })}</span>
      <b>R{Number(day.total_zar || 0).toLocaleString("en-ZA")}</b>
      <small>Platform R{Number(day.platform_zar || 0).toLocaleString("en-ZA")} · Direct R{Number(day.direct_zar || 0).toLocaleString("en-ZA")}</small>
    </div>)}
  </details>
</section>

<div className="earnings-balance-grid">
  <section className="request-card earnings-balance-card"><small>AVAILABLE FOR PAYOUT</small><h3>{liveBalanceResult?.error ? "Temporarily unavailable" : `R${platformHeldEarnings.toLocaleString("en-ZA")}`}</h3></section>
  <section className="request-card earnings-balance-card"><small>OUTSTANDING SERVICE FEE</small><h3>R{outstandingCommission.toLocaleString("en-ZA")}</h3></section>
</div>

<InstantWithdrawal availableAmount={instantEligibleEarnings} />

<details className="earnings-details earnings-section-details">
  <summary className="earnings-total-summary">
    <strong>Access Wallet</strong>
    <span className="earnings-summary-total">Balance R{accessWalletBalance.toLocaleString("en-ZA")}</span>
  </summary>
  <section className="request-card earnings-inner-card">
    <p>Use your Access Wallet to keep your account ready for offers.</p>
    {launchCredit && (
      <p className="privacy-note">
        {launchCredit.granted_at
          ? `R${100 - launchCredit.spent_zar} of your R100 sign-up credit remains for service fees on jobs.`
          : "Your R100 sign-up credit is reserved. It will be added once HGO approves your identity verification."}
      </p>
    )}
    <AccessWalletTopup />
  </section>
  {walletTransactions.length === 0 ? <p className="privacy-note">No wallet transactions yet.</p> : walletTransactions.map(item => <div className="earnings-compact-row" key={item.id}>
    <span>{(item.description || item.transaction_type.replaceAll("_", " ")).replace(/\bcommission\b/gi, "service fee")}</span>
    <b>{item.direction === "credit" ? "+" : "−"}R{item.amount_zar.toLocaleString("en-ZA")}</b>
    <small>{new Date(item.created_at).toLocaleString("en-ZA", { dateStyle:"medium", timeStyle:"short" })} · <span className="capitalize">{item.status}</span></small>
  </div>)}
</details>

<details className="earnings-details earnings-section-details">
  <summary className="earnings-total-summary">
    <strong>Completed job earnings</strong>
    <span className="earnings-summary-total">
      Direct payments R{directEftEarnings.toLocaleString("en-ZA")}
      <small>{earnings.length} recent records</small>
    </span>
  </summary>
  {earnings.length === 0 ? <p className="privacy-note">Completed-job earnings will appear here.</p> : earnings.map(item => <article className="earnings-job-row" key={item.id}>
    <div className="earnings-job-main">
      <div><b>{new Date(item.completed_at).toLocaleDateString("en-ZA", { dateStyle:"medium" })}</b><small>{item.payment_method === "direct_eft" ? "Direct payment" : "Platform payment"} · <span className="capitalize">{item.status.replaceAll("_", " ")}</span></small></div>
      <strong>R{item.net_earnings_zar.toLocaleString("en-ZA")}</strong>
    </div>
    <div className="button-row">
      <Link href={`/reviews/customer/${item.job_id}`} className="btn btn-outline-dark">View customer profile</Link>
    </div>
    <details className="earnings-details earnings-breakdown">
      <summary>View earnings breakdown</summary>
      <div className="earnings-compact-row"><span>Labour</span><b>R{item.labour_amount_zar.toLocaleString("en-ZA")}</b></div>
      <div className="earnings-compact-row"><span>Net earnings</span><b>R{item.net_earnings_zar.toLocaleString("en-ZA")}</b></div>
    </details>
  </article>)}
</details>

<details className="earnings-details earnings-section-details">
  <summary className="earnings-total-summary">
    <strong>Payout history</strong>
    <span className="earnings-summary-total">
      R{paidEarnings.toLocaleString("en-ZA")}
      <small>{payouts.length} recent records</small>
    </span>
  </summary>
  {payouts.length === 0 ? <p className="privacy-note">No payout requests yet.</p> : payouts.map(item => <div className="earnings-compact-row" key={item.id}>
    <span>{item.payout_type === "instant" ? "Instant withdrawal" : "Weekly payout"}<small>{new Date(item.requested_at).toLocaleString("en-ZA", { dateStyle:"medium", timeStyle:"short" })}</small></span>
    <b>R{item.net_amount_zar.toLocaleString("en-ZA")}<small className="capitalize">{item.status.replaceAll("_", " ")}</small></b>
    <details className="earnings-details earnings-breakdown"><summary>Details</summary><small>Gross R{item.gross_amount_zar.toLocaleString("en-ZA")} · Fee R{item.fee_amount_zar.toLocaleString("en-ZA")}</small><div className="context-help"><Link href={`/support?payout=${item.id}`} className="btn btn-navy">Get help with this payout</Link></div></details>
  </div>)}
</details>

<details className="earnings-details earnings-section-details" id="payout-bank-settings">
  <summary>Bank account &amp; payout settings</summary>
  <HandymanBankAccountForm />
  <p className="privacy-note">Weekly payouts are scheduled for Monday. Your bank details are stored securely.</p>
</details>
        </>}
        profile={<>
<div className="section-heading" id="my-profile"><h2>Profile</h2></div>
      {referralDashboard && <HandymanReferrals dashboard={referralDashboard as ReferralDashboard} />}
      <ProfilePhotoSettings handymanId={user.id} />
      <HandymanProfileForm profile={profile} />
      {marketingPreference && <MarketingPreferenceForm initial={marketingPreference as MarketingPreference} />}
      {offersTransport && !vehicleError && <TransportVehicleForm handymanId={user.id} profile={vehicle as VehicleProfile | null} />}
      {((offersTransport && vehicleError) || (requestsVehicleForm && !offersTransport)) &&
        <section id="transport-vehicle" className="request-card">
          <h3>Vehicle profile</h3>
          {offersTransport
            ? <p role="status">Vehicle details are currently unavailable. Refresh the page or <Link href="/support">contact HGO Support</Link>.</p>
            : <p>Choose Edit Profile above and save Rubble Removal or Small House &amp; Office Moves to add your vehicle.</p>}
        </section>}
      <div className="button-row"><Link href="/delete-account" className="btn btn-outline-dark">Delete account</Link></div>

        </>}
      />
    </div>
  </main>;
}
