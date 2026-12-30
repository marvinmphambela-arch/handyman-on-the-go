import "server-only";

export function liveBookingSettings() {
  const bookingPaymentsFlag = process.env.PAYSTACK_LIVE_BOOKING_PAYMENTS_ENABLED === "true";
  const bookingPayoutsFlag = process.env.PAYSTACK_LIVE_BOOKING_PAYOUTS_ENABLED === "true";
  const livePaymentKey = process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_live_") === true;
  const liveTransferKey = process.env.PAYSTACK_TRANSFER_SECRET_KEY?.startsWith("sk_live_") === true;
  const payoutsEnabled = bookingPayoutsFlag && livePaymentKey && liveTransferKey;

  return {
    bookingPaymentsFlag,
    bookingPayoutsFlag,
    livePaymentKey,
    liveTransferKey,
    payoutsEnabled,
    checkoutEnabled: bookingPaymentsFlag && payoutsEnabled,
    pilotJobId: process.env.PAYSTACK_LIVE_PILOT_JOB_ID,
  };
}

export function liveBookingPayoutsEnabled() {
  return liveBookingSettings().payoutsEnabled;
}

export function isLiveBookingPaymentReference(reference: string) {
  return /^hgo-booking-live-[a-f0-9]{32}$/.test(reference);
}

export function isLiveBookingPayoutReference(reference: string) {
  return /^hmg_live_(instant|weekly)_[a-f0-9]{32}$/.test(reference);
}
