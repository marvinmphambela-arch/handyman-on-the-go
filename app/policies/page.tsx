import { supportEmail, supportEmailHref } from "@/lib/support-contacts";
import type { Metadata } from "next";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Policies | Handyman on the Go",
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

export default async function PoliciesPage() {
  const commissionPercent = await getCommissionPercent();
  const serviceFee = commissionPercent === null
    ? "a service fee on the accepted labour amount"
    : `a service fee of ${commissionPercent}% of the accepted labour amount`;

  return <main className="request-page">
    <header className="request-nav">
      <div className="container request-nav-inner">
        <Link href="/" className="back-link">Handyman on the Go home</Link>
        <Link href="/help" className="back-link">Help</Link>
      </div>
    </header>
    <div className="container request-shell hgo-policies" style={{ display: "grid", gap: 24 }}>
      <div className="request-heading" style={{ marginBottom: 8 }}>
        <h1>Policies</h1>
        <p>Read HGO’s terms, payment, cancellation and privacy policies.</p>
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
        <p>HGO charges providers {serviceFee} on completed jobs. Verified providers can send offers with a R0 Access Wallet balance and view their service fees, wallet balance and transactions in Earnings.</p>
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
        <p>You can cancel an open request or cancel a confirmed booking before work starts. HGO shows the applicable callout cancellation fee before you confirm the cancellation. Once work has started, request a cancellation review through the booking.</p>
        <p>For duplicate platform payments, payments that could not be applied to a job, or other refund requests, contact HGO Support with the booking and payment reference. HGO reviews the circumstances and will explain the outcome and any refund due. For a direct payment, contact the provider who received the payment. HGO Support can help review the booking if you need assistance.</p>
      </section>
      <section className="request-card" id="privacy">
        <h2>Privacy Policy</h2>
        <p>BLK SMITH (Pty) Ltd, trading as Handyman on the Go (HGO), handles your personal information when you use the platform.</p>

        <h3>What we collect and why</h3>
        <p>We use your account and contact details to manage sign-in and help you use HGO. We use job descriptions, photos, locations, offers and booking records to match requests with handymen and help customers manage their bookings. We use payment records and support messages to help resolve payment, booking and safety concerns.</p>
        <p>Handymen submit an identity document and verification selfie so HGO can check their identity. Customers and handymen can also upload a profile photo.</p>
        <p>HGO measures visits to its public pages using a visit identifier stored for your browser session. We record the entry page, traffic source and campaign labels. We use the identifier to count sign-ups, job requests and bookings from those visits in aggregate reports. This helps us understand how people find HGO and which campaigns lead to bookings.</p>

        <h3>Required and optional information</h3>
        <p>We need your name, email address and phone number to create your account. To post a job, provide a description, add at least one photo and confirm the job location. Private access instructions are optional.</p>
        <p>Handymen must submit an identity document and selfie to complete identity verification. Without verification, they cannot receive matching job requests or send offers. Handymen also need a profile photo to send offers. Customer profile photos are optional.</p>

        <h3>Who can see your information</h3>
        <p>We share booking information with the people involved in the booking. A handyman you book can see your customer profile photo during an active booking. Customers can see a handyman’s profile photo on offers and confirmed bookings.</p>
        <p>Booking chat lets the customer and selected handyman coordinate an active booking. HGO removes the chat messages from the platform when the booking ends or the selected handyman changes.</p>
        <p>HGO stores identity documents and verification selfies in private storage. Authorised HGO staff access them to review verification. HGO uses service providers to host the platform and process platform payments.</p>

        <h3>Processing outside South Africa</h3>
        <p>HGO uses service providers outside South Africa to host the platform. Where personal information is transferred outside South Africa, POPIA requires safeguards for the transfer. Contact HGO Support to ask where your information is processed or what protections apply. We can check with our service providers for more detail when needed.</p>

        <h3>Retention and your requests</h3>
        <p>How long HGO keeps information depends on what it is used for, any open booking, dispute or safety concern, and any applicable legal or recordkeeping requirements.</p>
        <ul>
          <li><strong>Verification files.</strong> HGO removes identity documents and verification selfies from active storage within 30 days of telling you the verification decision. If verification is declined, you can appeal within 30 days of receiving the decision. If you appeal, HGO removes the files within 30 days after the appeal closes.</li>
          <li><strong>Verification outcome.</strong> HGO keeps the outcome and decision date while your account is active and removes that record within 30 days of account closure.</li>
          <li><strong>Profile photos.</strong> Customers can remove their profile photo in their account. Handymen can ask HGO Support to change or remove theirs. HGO aims to remove your photo from active storage within 30 days of account closure or approval of a deletion request.</li>
        </ul>
        <p>HGO may keep relevant information longer where needed for an investigation, an active dispute or a legal obligation. HGO reviews these cases and removes the information when there is no longer a lawful reason to keep it.</p>
        <p>To delete your account and associated personal data, use the <Link href="/delete-account">account deletion page</Link>. To request access or correction, ask about retention or ask for a review of a verification decision, email <a href={supportEmailHref}>HGO Support</a> with the email address on your HGO account.</p>
        <p>You may also lodge a complaint with South Africa’s <a href="https://inforegulator.org.za/complaints/">Information Regulator</a> about how HGO handles your personal information.</p>
      </section>
      <section className="request-card" id="contact">
        <h2>Contact information</h2>
        <address>
          <strong>BLK SMITH (Pty) Ltd, trading as Handyman on the Go</strong><br />
          20 Van Zyl Ham Street<br />
          Mindalore, Krugersdorp<br />
          1739, South Africa
        </address>
        <p>Email <a href={supportEmailHref}>{supportEmail}</a></p>
      </section>
    </div>
  </main>;
}
