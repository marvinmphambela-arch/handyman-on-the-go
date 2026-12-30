# Handyman on the Go — starter application

Mobile-first Next.js + TypeScript + Tailwind CSS starter for the Gauteng home-services marketplace.

## Included
- Responsive landing page and service discovery
- Three-step customer job-request wizard (front-end preview; not yet persisted)
- FairPrice calculation contract requiring administrator-configured rates
- Initial Supabase schema foundation
- Environment variable template

## Run locally
Requires Node.js 20.9+.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

## Supabase
1. Create a Supabase project.
2. Copy the project URL and anon/publishable key into `.env.local`.
3. Review `supabase/schema.sql` before applying it in the SQL Editor.
4. Add complete role-aware RLS policies and server-side transaction logic before enabling production writes.

## Project status

This is the first development scaffold, not a production-ready marketplace. Authentication, real photo uploads, database-backed request submission, live bidding, bookings, admin workflows, notifications, payments and comprehensive RLS policies remain to be implemented and tested. The request wizard currently runs as a browser preview and does not publish or persist jobs. No market price figures are supplied; FairPrice must use verified, admin-managed catalogue data.

## Live Paystack booking rollout

Production Render follows `fix/instant-payout-safety`. Leave both booking rollout flags off for the first deployment.

1. Verify that production Supabase has the booking safety review, eight-hour release, instant payout hardening and weekly payout reservation migrations. Apply [live_booking_payments.sql](supabase/live_booking_payments.sql) for receipt verification, followed by [live_booking_checkout_before_bank.sql](supabase/live_booking_checkout_before_bank.sql) to allow checkout before the handyman sets up a payout account. Existing live setups only need the second migration.
2. Confirm that the live payment and transfer keys belong to the HGO Paystack merchant, the live webhook reaches `https://handymanonthego.co.za/api/paystack/webhook`, and the merchant can fund and approve transfers. Complete and reconcile a controlled live booking through checkout, job completion and payout before widening access. Resolve earlier pending payment and payout attempts from their original Paystack references.
3. Set `PAYSTACK_LIVE_BOOKING_PAYOUTS_ENABLED=true` and `PAYSTACK_LIVE_BOOKING_PAYMENTS_ENABLED=true` on the production service when ready. A customer with a confirmed email can pay the accepted ZAR offer for an eligible in-progress Platform Payment booking. Withdrawable earnings use verified live receipts and the existing release time. Payouts require an active saved bank account and a live Paystack recipient.
4. Schedule HTTPS POST requests to `/api/internal/weekly-payouts` on Mondays in Johannesburg and to `/api/internal/weekly-payout-reconciliation` for regular status checks. Supply `Authorization: Bearer <WEEKLY_PAYOUT_CRON_TOKEN>` from the scheduler's secret environment. Weekly reservations include earnings released by Monday at 00:00 Johannesburg time. Approve transfers in Paystack where required.

To pause new booking checkouts, set `PAYSTACK_LIVE_BOOKING_PAYMENTS_ENABLED=false`. Keep the live keys and webhook configured to reconcile existing payments and payouts. If checkout initialization leaves an attempt without a saved link, verify the original reference in Paystack before changing the attempt or issuing a replacement. Review `refund_required` and `duplicate_paid` receipts from their saved references.
