import { supportEmail, supportEmailHref, supportPhone, supportPhoneHref } from "@/lib/support-contacts";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Help | Handyman on the Go",
  description: "Learn how to post a job, compare offers, join as a handyman and get support.",
};

export default function HelpPage() {
  return (
    <main className="request-page">
      <header className="request-nav">
        <div className="container request-nav-inner">
          <Link href="/" className="back-link">Handyman on the Go home</Link>
          <Link href="/policies" className="back-link">Policies</Link>
        </div>
      </header>
      <div className="container request-shell hgo-policies" style={{ display: "grid", gap: 24 }}>
        <div className="request-heading" style={{ marginBottom: 8 }}>
          <h1>Help</h1>
          <p>How to get started and find your way around Handyman on the Go.</p>
        </div>
        <section className="request-card">
          <h2>Post a job and compare offers</h2>
          <ol>
            <li>Choose <strong>Find a handyman</strong> and create a customer account or sign in.</li>
            <li>Under <strong>Post a job</strong>, describe what you need, add photos if helpful and confirm the location.</li>
            <li>Open <strong>My job requests</strong> to review offers and choose a handyman. Return there for booking updates, payment and completion.</li>
          </ol>
          <Link href="/account">Go to My job requests</Link>
        </section>
        <section className="request-card">
          <h2>Join as a handyman</h2>
          <ol>
            <li>Choose <strong>I’m a handyman</strong>, create an account and confirm your email.</li>
            <li>Follow the identity verification steps, then set up your profile, services and service areas.</li>
            <li>Once verified, use your dashboard to check for matching requests, send offers and manage bookings.</li>
          </ol>
          <Link href="/handyman">Go to the handyman dashboard</Link>
        </section>
        <section className="request-card">
          <h2>Sign in or get support</h2>
          <p>Use <strong>Sign in</strong> on the homepage to return to your dashboard. If you can’t sign in, request a password reset or email HGO Support.</p>
          <p><Link href="/forgot-password">Reset my password</Link></p>
          <p>For a booking issue, open the booking and choose <strong>Get help</strong> so the support request includes your booking.</p>
          <Link href="/support">Open HGO Support</Link>
          <p>Email <a href={supportEmailHref}>{supportEmail}</a><br />Call <a href={supportPhoneHref}>{supportPhone}</a></p>
        </section>
      </div>
    </main>
  );
}
