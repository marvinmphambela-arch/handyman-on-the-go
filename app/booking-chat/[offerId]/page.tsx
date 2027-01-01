import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { isBookingOfferId, type BookingConversation } from "@/lib/booking-chat";
import { createClient } from "@/lib/supabase/server";
import BookingChat from "./booking-chat";

export const metadata = { title: "Booking chat | Handyman On The Go" };

export default async function BookingChatPage({ params }: { params: Promise<{ offerId: string }> }) {
  const { offerId } = await params;
  if (!isBookingOfferId(offerId)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data, error } = await supabase.rpc("get_booking_chat", { p_offer_id: offerId });
  if (error?.code === "42501") notFound();
  if (error || !data) return <main className="request-page">
    <div className="container request-shell">
      <section className="request-card">
        <h1>Booking chat is unavailable</h1>
        <p>Refresh to try again or return to your dashboard.</p>
        <Link href="/account" className="btn btn-outline-dark">Back to dashboard</Link>
      </section>
    </div>
  </main>;

  return <BookingChat initial={data as BookingConversation} />;
}
