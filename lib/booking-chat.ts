export type BookingChatSummary = {
  offer_id: string;
  job_id: string;
  unread: number;
};

export type BookingMessage = {
  id: string;
  body: string;
  created_at: string;
  mine: boolean;
  unread: boolean;
};

export type BookingConversation = {
  chat_id: string;
  offer_id: string;
  job_id: string;
  job_title: string;
  viewer_role: "customer" | "handyman";
  other_name: string | null;
  status: "confirmed" | "in_progress" | "under_review";
  can_send: boolean;
  chat_blocked?: boolean;
  blocked_by_viewer?: boolean;
  confirmed_at: string | null;
  en_route_at: string | null;
  arrived_at: string | null;
  messages: BookingMessage[];
  has_older: boolean;
};

export function isBookingOfferId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

export function bookingChatHref(offerId: string) {
  return "/booking-chat/" + offerId;
}

export function bookingChatNotificationLink(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || !("booking_chat_offer_id" in metadata)) return null;
  const offerId = metadata.booking_chat_offer_id;
  return isBookingOfferId(offerId) ? bookingChatHref(offerId) : null;
}
