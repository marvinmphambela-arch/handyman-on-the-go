import type { Metadata } from "next";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Help & Policies | Handyman on the Go",
  description: "Handyman on the Go terms, pricing, payments, verification, cancellations, refunds, privacy and contact details.",
};

const sections = [
  ["terms", "Terms of Service"],
  ["pricing", "Pricing structure"],
  ["payments", "Payment process"],
  ["verification", "Verification process"],
  ["refunds-and-cancellations", "Refund & Cancellation Policy"],
  ["privacy", "Privacy Policy"],
  ["contact", "Contact information"],
] as const;

async function getCommissionPercent() {
  try {
    const { data } = await createAdminClient()
      .from("platform_financial_settings")
      .select("commission_percent")
      .eq("id", true)
      .single();
    return typeof data?.commission_percent === "number" ? data.commission_percent : null;
  } catch {
    return null;
  }
}

export default async function HelpAndPoliciesPage() {
  const commissionPercent = await getCommissionPercent();
  const commission = commissionPercent === null
    ? "a commission on the accepted labour amount"
    : `a commission of ${commissionPercent}% of the accepted labour amount`;

  return <main className="request-page">
    <header className="request-nav">
      <div className="container request-nav-inner">
        <Link href="/" className="back-link">Handyman on the Go home</Link>
      </div>
    </header>
    <div className="container request-shell hgo-policies">
      <div className="request-heading">
        <h1>Help &amp; Policies</h1>
        <p>Information for customers and service providers using Handyman on the Go.</p>
      </div>
      <nav className="request-card policy-contents" aria-labelledby="policy-contents-heading">
        <h2 id="policy-contents-heading">On this page</h2>
        <ul>{sections.map(([id, title]) => <li key={id}><a href={`#${id}`}>{title}</a></li>)}</ul>
      </nav>
      <section className="request-card" id="terms">
        <h2>Terms of Service</h2>
        <p>BLK SMITH (Pty) Ltd, trading as Handyman on the Go (HGO), operates a marketplace where customers can post job requests, compare offers and book independent service providers. The provider you book performs the work.</p>
        <p>Keep your account and booking information accurate. Customers and providers should agree on the scope, price and timing before work starts, and agree to any changes before additional work is performed. Treat other users respectfully and report safety or booking concerns to HGO Support.</p>
        <p>These terms do not limit any rights you have under applicable South African law.</p>
      </section>
      <section className="request-card" id="pricing">
        <h2>Pricing structure</h2>
        <p>Independent providers set their own quotes in South African rand. Compare the offers you receive and review the quoted price and what it covers before booking. Where available, FairPrice provides a guide to labour costs for the service and area. The accepted offer sets the agreed price.</p>
        <p>HGO charges providers {commission}. Providers use the Access Wallet for applicable commission and can see their balance and transactions in Earnings.</p>
      </section>
      <section className="request-card" id="payments">
        <h2>Payment process</h2>
        <p>Customers choose a payment method when posting a job. The provider can see that choice before making an offer.</p>
        <ul>
          <li><strong>Platform payment.</strong> Where available, pay the agreed amount through Paystack after the work is finished. Once payment is verified, confirm completion in HGO.</li>
          <li><strong>Direct payment.</strong> Pay the provider directly in cash or by EFT, then confirm completion in HGO.</li>
        </ul>
      </section>
      <section className="request-card" id="verification">
        <h2>Verification process</h2>
        <p>Handymen confirm their email and submit an identity document and a selfie through their HGO account. Authorised HGO administrators review the submission. The handyman can check the outcome in their account and must pass identity verification before receiving matching job requests and sending offers.</p>
      </section>
      <section className="request-card" id="refunds-and-cancellations">
        <h2>Refund &amp; Cancellation Policy</h2>
        <p>You can cancel an open request or cancel a confirmed booking before work starts. R250 in travel compensation may apply once five minutes have passed after your handyman marks themselves as on the way. HGO shows any applicable amount before you confirm the cancellation. Once work has started, request a cancellation review through the booking.</p>
        <p>For duplicate platform payments, payments that could not be applied to a job, or other refund requests, contact HGO Support with the booking and payment reference. HGO reviews the circumstances and will explain the outcome and any refund due. For a direct payment, contact the provider who received the payment. HGO Support can help review the booking if you need assistance.</p>
      </section>
      <section className="request-card" id="privacy">
        <h2>Privacy Policy</h2>
        <p>BLK SMITH (Pty) Ltd, trading as Handyman on the Go, uses account, contact and booking information to operate HGO, connect customers with handymen, and provide booking and safety support.</p>
        <h3>Profile photos and verification uploads</h3>
        <p>HGO stores uploaded profile photos in its platform storage and controls access according to the user’s role and booking relationship. A booked handyman can see the customer’s photo during an active booking. Customers can see handyman photos on offers and confirmed bookings.</p>
        <p>HGO stores identity documents and verification selfies in private storage. Authorised HGO administrators access them for identity review.</p>
        <h3>Retention, access and deletion requests</h3>
        <p>We keep your current profile photo while your account is active. When a replacement is saved, we remove the previous photo from active storage. Customers can remove their photo in their account. If you close your account or we approve a deletion request, we aim to remove your photo from active storage within 30 days.</p>
        <p>We delete identity documents and verification selfies from active storage within 30 days of telling you our decision. If we decline your verification, you have 30 days to appeal through HGO Support. If you appeal, we delete the files within 30 days after the appeal closes. We keep the verification outcome and decision date while your account is active.</p>
        <p>We may keep files longer when needed for a legal obligation, investigation or active dispute. Our Information Officer approves, documents and reviews these exceptions.</p>
        <p>To request access, correction or deletion, or to ask about retention, email <a href="mailto:support@handymanonthego.co.za">HGO Support</a>.</p>
      </section>
      <section className="request-card" id="contact">
        <h2>Contact information</h2>
        <address>
          <strong>BLK SMITH (Pty) Ltd, trading as Handyman on the Go</strong><br />
          20 Van Zyl Ham Street<br />
          Mindalore, Krugersdorp<br />
          1739, South Africa
        </address>
        <p>Email <a href="mailto:support@handymanonthego.co.za">support@handymanonthego.co.za</a><br />
          Phone <a href="tel:+27605075446">+27 60 507 5446</a></p>
      </section>
    </div>
  </main>;
}
