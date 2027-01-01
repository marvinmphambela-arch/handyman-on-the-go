const pages = new Set(["/", "/login", "/signup", "/request", "/help", "/policies"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type WebsiteVisit = {
  id: string;
  landingPage: string;
  source: string;
  medium: string;
  campaign: string;
  content: string;
};

export function isWebsiteAnalyticsPage(path: string) {
  return pages.has(path);
}

export function campaignLabel(value: unknown) {
  if (typeof value !== "string") return "";
  const label = value.trim().toLowerCase().replace(/\s+/g, "-");
  return /^[a-z0-9][a-z0-9_-]{0,79}$/.test(label) ? label : "";
}

export function parseWebsiteVisit(value: unknown): WebsiteVisit | null {
  if (!value || typeof value !== "object") return null;
  const fields = value as Record<string, unknown>;
  const { id, landingPage } = fields;
  if (typeof id !== "string" || !uuid.test(id) ||
      typeof landingPage !== "string" || !isWebsiteAnalyticsPage(landingPage)) return null;
  return {
    id,
    landingPage,
    source: campaignLabel(fields.source) || "direct",
    medium: campaignLabel(fields.medium),
    campaign: campaignLabel(fields.campaign),
    content: campaignLabel(fields.content),
  };
}
