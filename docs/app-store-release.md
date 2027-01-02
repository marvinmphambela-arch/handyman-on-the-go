# Handyman on the Go store release

## Listing copy

**App name** Handyman on the Go

**App Store subtitle** Book local help for your home

**Google Play short description** Post a job, compare offers and book a local handyman for your home.

Need help with a repair, installation or home maintenance job? Handyman on the Go lets you post what you need, add a photo and compare offers from handymen in your area. See the call-out fee, labour and scope of work before choosing an offer. Follow booking updates and message your handyman from the active booking.

If you’re a handyman, create a profile, add your skills and service areas, and verify your identity. Find matching jobs, send itemised offers and manage bookings and earnings from your account.

## Store details

- Support and privacy links use the HGO website. [Support](https://handymanonthego.co.za/support) · [Privacy](https://handymanonthego.co.za/policies#privacy)
- The Google Play account deletion URL is `/delete-account` on the HGO domain. Verify that it opens while signed out after the web release.
- Capture screenshots from the release builds using demo data. Show Post a job with a photo, an itemised offer, an active booking and the handyman dashboard.
- Verify the data disclosures against the shipping builds and service providers. Include account details, job location and photos, identity verification, support and chat, payments and payouts, analytics and notification registrations where applicable.
- Prepare separate customer and handyman demo accounts that let reviewers inspect both workflows. Share credentials privately through each store’s review console. Use a test booking and payment environment.

## Beta release

1. Verify the organisation accounts under HGO’s registered company. [Apple Developer Program](https://developer.apple.com/programs/enroll/) · [Google Play Console registration](https://support.google.com/googleplay/android-developer/answer/6112435)
2. Apply `supabase/account_deletion_requests.sql`, `supabase/booking_chat_controls.sql` and `supabase/allow_offers_without_prepaid_wallet.sql` to the beta database before deploying the matching web build. Verify that deletion cases appear under **Admin → Support queue → Account deletion**.
3. Assign verified deletion requests to HGO staff authorised to complete them. Check open bookings, balances, payouts, disputes and required retention before removing account data. Confirm completion to the requester and resolve the case. Test this with a demo account before offering the flow to customers.
4. Prepare the signed iPhone and Android builds for the same HGO backend and mobile screens. Test camera and photo upload, returning from Paystack, and opening a booking from a notification received while the phone is locked.
5. Demonstrate that a verified handyman can send and revise an offer with a R0 Access Wallet balance. HGO charges its service fee on completed jobs. Paystack processes payment for physical, in-person jobs. [Apple payments guidance](https://developer.apple.com/app-store/review/guidelines/#payments) · [Google Play payments guidance](https://support.google.com/googleplay/android-developer/answer/9858738)
6. Use TestFlight and Google Play internal testing to run both end-to-end journeys. Include requesting deletion, reporting a chat, blocking a participant, and confirming that chat messages expire when the booking ends.
