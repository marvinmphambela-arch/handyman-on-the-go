"use client";

import { campaignLabel, isWebsiteAnalyticsPage, parseWebsiteVisit, type WebsiteVisit } from "./website-analytics";

const storageKey = "hgo-website-visit";
const sessionLength = 30 * 60 * 1000;

type BrowserVisit = {
  visit: WebsiteVisit;
  seenAt: number;
  saved: boolean;
};

let current: BrowserVisit | undefined;
let pending: { id: string; result: Promise<string | null> } | undefined;

function inboundSource(referrer: string, hostname: string) {
  if (!referrer) return "direct";
  try {
    const host = new URL(referrer).hostname;
    if (!host || host.replace(/^www\./, "") === hostname.replace(/^www\./, "")) return "direct";
    if (host === "facebook.com" || host.endsWith(".facebook.com")) return "facebook";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (/^(?:www\.)?google\.(?:com|co\.za)$/.test(host)) return "google";
  } catch {
    return "direct";
  }
  return "referral";
}

function readVisit(): BrowserVisit | undefined {
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
    const visit = parseWebsiteVisit(stored?.visit);
    if (visit && Number.isFinite(stored.seenAt)) {
      return { visit, seenAt: stored.seenAt, saved: stored.saved === true };
    }
  } catch {
    // A blocked or invalid session store can use the current page's memory.
  }
}

function persistVisit(visit: BrowserVisit) {
  current = visit;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(visit));
  } catch {
    // The in-memory visit still deduplicates calls on this page.
  }
}

async function saveVisit(visit: WebsiteVisit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1800);
  try {
    const response = await fetch("/api/analytics/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(visit),
      keepalive: true,
      signal: controller.signal,
    });
    if (!response.ok) return null;
    if (current?.visit.id === visit.id) persistVisit({ ...current, saved: true });
    return visit.id;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    if (pending?.id === visit.id) pending = undefined;
  }
}

export function recordWebsiteVisit(): Promise<string | null> {
  if (typeof window === "undefined" || !isWebsiteAnalyticsPage(window.location.pathname) ||
      navigator.doNotTrack === "1" ||
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) {
    return Promise.resolve(null);
  }

  const query = new URLSearchParams(window.location.search);
  const taggedSource = campaignLabel(query.get("utm_source")) || (query.has("fbclid") ? "facebook" : "");
  const source = taggedSource || inboundSource(document.referrer, location.hostname);
  const medium = campaignLabel(query.get("utm_medium"));
  const campaign = campaignLabel(query.get("utm_campaign"));
  const content = campaignLabel(query.get("utm_content"));
  const previous = current ?? readVisit();
  const now = Date.now();
  const tagged = taggedSource || medium || campaign || content;
  const changedCampaign = tagged && (!previous || previous.visit.source !== source ||
    previous.visit.medium !== medium || previous.visit.campaign !== campaign || previous.visit.content !== content);

  let active: BrowserVisit;
  if (previous && previous.seenAt <= now && now - previous.seenAt < sessionLength && !changedCampaign) {
    active = { ...previous, seenAt: now };
  } else {
    if (typeof globalThis.crypto?.randomUUID !== "function") return Promise.resolve(null);
    active = {
      visit: { id: crypto.randomUUID(), landingPage: location.pathname, source, medium, campaign, content },
      seenAt: now,
      saved: false,
    };
  }
  persistVisit(active);
  if (active.saved) return Promise.resolve(active.visit.id);
  if (pending?.id === active.visit.id) return pending.result;
  const result = saveVisit(active.visit);
  pending = { id: active.visit.id, result };
  return result;
}
