"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

export default function AdminSessionActivity({ supportCase }: { supportCase?: string }) {
  useEffect(() => {
    const supabase = createClient();
    let nextTouch = 0;
    let disposed = false;
    async function checkSession(record: boolean) {
      if (document.visibilityState !== "visible") return;
      if (record && Date.now() < nextTouch) return;
      if (record) nextTouch = Date.now() + 60_000;
      const { data, error } = await supabase.rpc(record ? "touch_hgo_admin_session" : "hgo_admin_session_status");
      if (disposed || error) return;
      const query = supportCase ? `?supportCase=${encodeURIComponent(supportCase)}` : "";
      if (data === "reauthenticate") window.location.replace(`/login${query}`);
      if (data === "mfa_required") window.location.replace(`/admin/mfa${query}`);
      if (data === "not_admin") window.location.replace("/account");
    }
    const recordActivity = () => void checkSession(true);
    const checkStatus = () => void checkSession(false);
    const interval = window.setInterval(checkStatus, 15_000);
    document.addEventListener("visibilitychange", checkStatus);
    window.addEventListener("pointerdown", recordActivity);
    window.addEventListener("keydown", recordActivity);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", checkStatus);
      window.removeEventListener("pointerdown", recordActivity);
      window.removeEventListener("keydown", recordActivity);
    };
  }, [supportCase]);
  return null;
}
