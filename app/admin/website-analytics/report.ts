import "server-only";

import { createClient } from "@/lib/supabase/server";

export const timeRanges = [7, 30, 90] as const;
export type TimeRange = typeof timeRanges[number];

export function readTimeRange(days: string | string[] | null | undefined): TimeRange {
  return days === "7" ? 7 : days === "90" ? 90 : 30;
}

export const websiteMetrics = [
  { key: "visits", label: "Visits" },
  { key: "customer_signups", label: "Customer sign-ups" },
  { key: "handyman_signups", label: "Handyman sign-ups" },
  { key: "jobs_posted", label: "Jobs posted" },
  { key: "bookings", label: "Bookings made" },
] as const;

type Metrics = Record<(typeof websiteMetrics)[number]["key"], number>;
type Campaign = Metrics & {
  source: string;
  medium: string;
  campaign: string;
  content: string;
  landing_page: string;
};

type WebsiteAnalytics = Metrics & {
  by_day: { day: string; visits: number }[];
  campaign_count: number;
  campaigns: Campaign[];
};

export async function getWebsiteAnalytics(days: TimeRange) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { status: "signed-out" } as const;

    const { data, error } = await supabase.rpc("admin_website_analytics", { p_days: days });
    if (error?.code === "42501") return { status: "forbidden" } as const;
    if (error?.code === "PGRST202" || error?.code === "42883") return { status: "setup-required" } as const;
    if (error || !data) return { status: "unavailable" } as const;
    return { status: "ok", report: data as WebsiteAnalytics } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
