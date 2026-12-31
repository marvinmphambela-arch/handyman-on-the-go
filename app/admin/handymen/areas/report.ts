import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const missingServiceArea = "Area not set";
export const areaReportMetrics = [
  { key: "registered", label: "Registered" },
  { key: "registered_last_30_days", label: "Joined in last 30 days" },
  { key: "identity_verified", label: "Identity verified" },
  { key: "not_verified", label: "Not verified" },
  { key: "under_review", label: "Under review" },
  { key: "verified_and_available", label: "Verified and available" },
] as const;

type AreaRow = { service_area: string | null } & Record<(typeof areaReportMetrics)[number]["key"], number>;

type HandymanProfile = {
  id: string;
  created_at: string;
  service_areas: (string | null)[] | null;
  verification_status: string | null;
  account_status: string;
  available: boolean | null;
};

export async function getHandymanAreaReport() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { status: "signed-out" } as const;

    const { data: isAdmin, error: permissionError } = await supabase.rpc("is_hgo_admin");
    if (permissionError) return { status: "unavailable" } as const;
    if (isAdmin !== true) return { status: "forbidden" } as const;

    const admin = createAdminClient();
    const countsByArea = new Map<string | null, AreaRow>();
    const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    let afterId: string | null = null;

    for (;;) {
      const query = admin.from("profiles")
        .select("id, created_at, service_areas, verification_status, account_status, available")
        .eq("role", "handyman")
        .order("id", { ascending: true })
        .limit(500);
      if (afterId !== null) query.gt("id", afterId);
      const { data: profiles, error } = await query.returns<HandymanProfile[]>();
      if (error || !profiles) return { status: "unavailable" } as const;
      if (!profiles.length) break;

      for (const profile of profiles) {
        const areas = (profile.service_areas ?? [])
          .map(area => area?.trim()).filter((area): area is string => Boolean(area));
        const verified = profile.verification_status === "approved";
        const verifiedAndAvailable = verified && profile.account_status === "active" && profile.available === true;
        const recentlyJoined = Date.parse(profile.created_at) >= recentCutoff;

        for (const area of new Set<string | null>(areas.length ? areas : [null])) {
          const row = countsByArea.get(area) ?? {
            service_area: area,
            registered: 0,
            registered_last_30_days: 0,
            identity_verified: 0,
            not_verified: 0,
            under_review: 0,
            verified_and_available: 0,
          };
          row.registered++;
          row.registered_last_30_days += Number(recentlyJoined);
          row.identity_verified += Number(verified);
          row.not_verified += Number(!verified);
          row.under_review += Number(profile.verification_status === "under_review");
          row.verified_and_available += Number(verifiedAndAvailable);
          countsByArea.set(area, row);
        }
      }

      afterId = profiles[profiles.length - 1].id;
    }

    const rows = [...countsByArea.values()].sort((a, b) =>
      Number(a.service_area === null) - Number(b.service_area === null)
      || b.registered - a.registered
      || b.verified_and_available - a.verified_and_available
      || b.registered_last_30_days - a.registered_last_30_days
      || (a.service_area ?? "").localeCompare(b.service_area ?? "", "en-ZA")
    );
    return { status: "ok", rows } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
