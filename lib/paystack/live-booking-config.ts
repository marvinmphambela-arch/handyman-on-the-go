import "server-only";

export function liveBookingPayoutsEnabled() {
  return process.env.PAYSTACK_LIVE_BOOKING_PAYOUTS_ENABLED === "true"
    && process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_live_") === true
    && process.env.PAYSTACK_TRANSFER_SECRET_KEY?.startsWith("sk_live_") === true;
}

export function isLiveBookingPaymentReference(reference: string) {
  return /^hgo-booking-live-[a-f0-9]{32}$/.test(reference);
}

export function isLiveBookingPayoutReference(reference: string) {
  return /^hmg_live_(instant|weekly)_[a-f0-9]{32}$/.test(reference);
}
