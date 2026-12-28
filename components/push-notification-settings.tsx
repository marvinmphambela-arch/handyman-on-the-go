"use client";

import { useEffect, useState } from "react";

const supported = () => window.isSecureContext && "serviceWorker" in navigator
  && "PushManager" in window && "Notification" in window;

export default function PushNotificationSettings() {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!supported()) return;
    setAvailable(true);
    let cancelled = false;
    async function refresh() {
      setPermission(Notification.permission);
      if (Notification.permission !== "granted") {
        setEnabled(false);
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        if (!cancelled) setEnabled(false);
        return;
      }
      const response = await fetch("/api/push/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint, check: true })
      });
      if (!cancelled) setEnabled(response.status === 204);
    }
    const refreshOnReturn = () => { void refresh().catch(() => {}); };
    refreshOnReturn();
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, []);

  async function update() {
    setBusy(true);
    setMessage("");
    try {
      const nextPermission = Notification.permission === "granted"
        ? "granted" : await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted") {
        setMessage("Allow notifications in your device settings to receive alerts.");
        return;
      }

      const registration = await navigator.serviceWorker.register("/push-sw.js");
      const active = registration.active ? registration : await navigator.serviceWorker.ready;
      let subscription = await active.pushManager.getSubscription();

      if (!subscription) {
        const response = await fetch("/api/push/subscription", { cache: "no-store" });
        const { publicKey } = await response.json();
        if (!publicKey) {
          setMessage("Push notifications are not available yet.");
          return;
        }
        const encodedKey = publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=");
        const applicationServerKey = Uint8Array.from(atob(encodedKey), character => character.charCodeAt(0));
        subscription = await active.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      }

      if (subscription) {
        const response = await fetch("/api/push/subscription", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(subscription.toJSON())
        });
        if (!response.ok) throw new Error("Subscription update failed.");
      }

      setEnabled(true);
    } catch {
      setMessage("We couldn’t update device alerts. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!available) return null;

  return <div className="device-alert-settings">
    {enabled || permission === "denied" ? (
      <p className="form-hint">Manage device alerts in your device’s notification settings.</p>
    ) : (
      <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={update}>
        Allow device alerts
      </button>
    )}
    {message && <p className="form-hint" role="status">{message}</p>}
  </div>;
}
