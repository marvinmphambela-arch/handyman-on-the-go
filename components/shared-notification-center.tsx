"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supportCaseLink } from "@/lib/support-case-link";
import { bookingChatNotificationLink } from "@/lib/booking-chat";
import { handymanVerificationReminder } from "@/lib/handyman-verification-notification";
import PushNotificationSettings from "./push-notification-settings";
import { createClient } from "@/lib/supabase/client";

type NotificationRow = {
  id: string;
  recipient_role: "customer" | "handyman" | "admin";
  job_id: string | null;
  metadata: unknown;
  notification_type: string;
  title: string;
  message: string;
  read_at: string | null;
  created_at: string;
};

const styles: Record<string, { icon: string; tone: string }> = {
  booking_under_review: { icon: "ℹ️", tone: "muted" },
  support_reply: { icon: "💬", tone: "offer" },
  booking_chat_message: { icon: "💬", tone: "offer" },
  [handymanVerificationReminder.type]: { icon: "🪪", tone: "offer" },
  handyman_offer_received: { icon: "💬", tone: "offer" },
  new_matching_job: { icon: "🧰", tone: "success" },
  offer_accepted: { icon: "🎉", tone: "success" },
  offer_not_selected: { icon: "↗", tone: "muted" },
  handyman_en_route: { icon: "🚗", tone: "travel" },
  handyman_arrival_requested: { icon: "📍", tone: "travel" },
  customer_confirmed_start: { icon: "✓", tone: "success" },
  work_started: { icon: "🛠️", tone: "work" },
  job_completed: { icon: "✓", tone: "success" },
  booking_cancelled: { icon: "⚠️", tone: "warning" },
};

function timeLabel(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function SharedNotificationCenter({ role }: { role: "customer" | "handyman" | "admin" }) {
  const router = useRouter();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(true);
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    let checking = false;
    const refreshPushWorker = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        if (registration?.active &&
          new URL(registration.active.scriptURL).pathname === "/push-sw.js") {
          await registration.update();
        }
      } catch {
        // An offline app can retry its existing registration on return.
      } finally {
        checking = false;
      }
    };

    void refreshPushWorker();
    document.addEventListener("visibilitychange", refreshPushWorker);
    return () => document.removeEventListener("visibilitychange", refreshPushWorker);
  }, []);

  const loadNotifications = useCallback(async () => {
    const { data, error: queryError } = await supabase
      .from("notifications")
      .select("id, recipient_role, job_id, metadata, notification_type, title, message, read_at, created_at")
      .eq("recipient_role", role)
      .is("read_at", null)
      .order("created_at", { ascending: false })
      .limit(30);

    if (queryError) {
      setError("Notifications could not be loaded. Please refresh the page.");
    } else {
      setError("");
      setItems((data ?? []) as NotificationRow[]);
    }
    setLoading(false);
  }, [role, supabase]);

  useEffect(() => {
    let active = true;
    void loadNotifications();

    const channel = supabase
      .channel(`shared-notifications-${role}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "notifications",
      }, (payload) => {
        if (!active) return;
        void loadNotifications();
        if (
          payload.eventType === "INSERT" &&
          payload.new.recipient_role === role &&
          ["handyman_offer_received", "offer_accepted", "offer_not_selected", "handyman_arrival_requested", "customer_confirmed_start", "booking_chat_message"].includes(payload.new.notification_type)
        ) {
          router.refresh();
        }
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [loadNotifications, role, router, supabase]);

  const unreadCount = items.filter(item => !item.read_at).length;

  async function markAsRead(id: string) {
    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("id", id)
      .is("read_at", null);

    if (updateError) {
      setError("We couldn't mark that notification as read. Please try again.");
      return;
    }
    setItems(current => current.filter(item => item.id !== id));
  }

  async function markAllAsRead() {
    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .is("read_at", null);

    if (updateError) {
      setError("We couldn't mark notifications as read. Please try again.");
      return;
    }
    setItems([]);
  }

  return (
    <section className="shared-notifications" aria-label="Notifications">
      <button
        className="shared-notifications-heading"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}
      >
        <span className="shared-notifications-heading-icon" aria-hidden="true">🔔</span>
        <span className="shared-notifications-heading-copy">
          <strong>Notifications</strong>
          <small>{unreadCount > 0 ? `${unreadCount} unread update${unreadCount === 1 ? "" : "s"}` : "You're all caught up"}</small>
        </span>
        {unreadCount > 0 && <span className="shared-notifications-count" aria-label={`${unreadCount} unread`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
        <span className="shared-notifications-chevron" aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>

      {expanded && (
        <div className="shared-notifications-body">
          <div className="shared-notifications-toolbar">
            <span>Recent updates</span>
            {unreadCount > 0 && <button type="button" onClick={markAllAsRead}>Mark all as read</button>}
          </div>
          <PushNotificationSettings />
          {error && <p className="shared-notifications-error" role="alert">{error}</p>}
          {loading ? <p className="shared-notifications-empty">Loading your notifications…</p> :
            items.length === 0 ? <p className="shared-notifications-empty">{role === "admin" ? "New signups and support messages will appear here." : "Offer, booking and support updates will appear here."}</p> :
              <div className="shared-notifications-list">
                {items.map(item => {
                  const style = styles[item.notification_type] ?? { icon: "🔔", tone: "muted" };
                  const isNewJob = item.notification_type === "new_matching_job";
                  const isVerificationReminder = role === "handyman" && item.notification_type === handymanVerificationReminder.type;
                  const caseHref = ["support_reply", "admin_support_message"].includes(item.notification_type) ? supportCaseLink(item.metadata) : null;
                  const chatHref = item.notification_type === "booking_chat_message" ? bookingChatNotificationLink(item.metadata) : null;
                  const href = isVerificationReminder ? handymanVerificationReminder.href : chatHref ?? caseHref ?? (role === "admin"
                    ? item.notification_type === "admin_support_message" ? "/support" : "/admin#accounts"
                    : isNewJob
                    ? "/handyman#new-jobs"
                    : item.job_id
                      ? role === "customer"
                        ? `/account#job-${item.job_id}`
                        : `/handyman?section=bookings#booking-${item.job_id}`
                      : role === "customer" ? "/account" : "/handyman");
                  return (
                    <article className={`shared-notification-item ${item.read_at ? "is-read" : "is-unread"}`} key={item.id}>
                      <span className={`shared-notification-icon tone-${style.tone}`} aria-hidden="true">{style.icon}</span>
                      <div className="shared-notification-copy">
                        <div className="shared-notification-title-row">
                          <strong>{item.title}</strong>
                          {!item.read_at && <span className="shared-notification-unread-dot" aria-label="Unread" />}
                        </div>
                        <p>{item.message}</p>
                        <small>{timeLabel(item.created_at)}</small>
                        <div className="shared-notification-actions">
                          <Link href={href} onClick={(event) => {
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                            if (!chatHref && !caseHref && role === "customer" && item.job_id) {
                              const card = document.getElementById(`job-${item.job_id}`);
                              if (card) {
                                event.preventDefault();
                                const group = card.closest<HTMLDetailsElement>("details.customer-job-group");
                                if (group) group.open = true;
                                const details = card.querySelector<HTMLDetailsElement>("details.customer-job-details");
                                if (details) details.open = true;
                                if (window.location.hash !== new URL(href, window.location.href).hash) {
                                  window.history.pushState(null, "", href);
                                }
                                card.focus({ preventScroll: true });
                                card.scrollIntoView({ block: "start" });
                              }
                            }
                            if (!item.read_at) void markAsRead(item.id);
                          }}>{isVerificationReminder ? "Open Identity Verification" : chatHref ? "Open chat" : role === "admin" ? item.notification_type === "admin_support_message" ? "Open support case" : "View accounts" : caseHref ? "View reply" : isNewJob ? "View job opportunities" : "View booking"}</Link>
                          {!item.read_at && <button type="button" onClick={() => void markAsRead(item.id)}>Mark as read</button>}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>}
        </div>
      )}
    </section>
  );
}
