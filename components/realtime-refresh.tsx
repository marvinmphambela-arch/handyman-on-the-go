"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function RealtimeRefresh() {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("handyman-on-the-go-live-updates")
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => {
        router.refresh();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "job_offers" }, () => {
        router.refresh();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "handyman_notifications" }, () => {
        router.refresh();
      })
      .subscribe();

    function refreshVisibleDashboard() {
      if (!document.hidden) router.refresh();
    }

    // Keep bookings current if realtime is disconnected or an event is missed.
    const timer = window.setInterval(refreshVisibleDashboard, 15000);
    document.addEventListener("visibilitychange", refreshVisibleDashboard);
    window.addEventListener("online", refreshVisibleDashboard);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisibleDashboard);
      window.removeEventListener("online", refreshVisibleDashboard);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  return null;
}
