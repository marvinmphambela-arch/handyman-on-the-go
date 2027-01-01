import Link from "next/link";
import { bookingChatHref, type BookingChatSummary } from "@/lib/booking-chat";

export default function BookingChatLink({ chat, label }: { chat: BookingChatSummary; label: string }) {
  const unreadLabel = chat.unread > 99 ? "99+" : chat.unread;
  const unreadDescription = chat.unread === 1 ? "1 unread message" : chat.unread + " unread messages";
  return <Link href={bookingChatHref(chat.offer_id)} prefetch={false} className="btn btn-outline-dark">
    {label}
    {chat.unread > 0 && <span className="shared-notifications-count" aria-label={unreadDescription}>
      {unreadLabel}
    </span>}
  </Link>;
}
