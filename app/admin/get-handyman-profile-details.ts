"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function getHandymanProfileDetails(accountId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: caller } = await supabase.from("profiles")
    .select("role").eq("id", user.id).maybeSingle();
  if (caller?.role !== "admin") return null;

  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(accountId)) return null;

  const admin = createAdminClient();
  const { data: profile, error } = await admin.from("profiles")
    .select("services, service_areas").eq("id", accountId).eq("role", "handyman").maybeSingle();
  if (error || !profile) return null;

  const { data, error: accountError } = await admin.auth.admin.getUserById(accountId);
  return {
    email: accountError ? null : data.user?.email ?? null,
    emailUnavailable: Boolean(accountError),
    services: (profile.services ?? []) as string[],
    areas: (profile.service_areas ?? []) as string[],
  };
}
