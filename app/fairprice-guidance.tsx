"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Guidance = { low_zar: number | null; high_zar: number | null; hourly_zar: number | null; area: string };

export default function FairPriceGuidance({ service, city, suburb, urgency, province }: {
  service: string; city: string; suburb: string | null; urgency: string; province: string | null;
}) {
  const [guidance, setGuidance] = useState<Guidance | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await createClient().rpc("get_fairprice_labour_guidance", {
        p_service: service, p_city: city, p_suburb: suburb, p_urgency: urgency, p_province: province
      }).maybeSingle();
      if (!active) return;
      setGuidance(data as Guidance | null);
      setStatus(error ? "error" : "ready");
    }
    if (service && city.trim()) void load();
    return () => { active = false; };
  }, [service, city, suburb, urgency, province]);

  if (!service || !city.trim()) return null;
  if (!guidance) {
    const message = status === "error" ? "FairPrice guidance could not be loaded."
      : status === "loading" ? "Checking FairPrice guidance…"
      : "FairPrice has no verified labour guidance for this service and area yet.";
    return <p className="form-hint" role="status">{message}</p>;
  }
  const money = (value: number) => `R${value.toLocaleString("en-ZA")}`;
  const range = guidance.low_zar !== null && guidance.high_zar !== null
    ? (guidance.low_zar === guidance.high_zar ? money(guidance.low_zar) : `${money(guidance.low_zar)}–${money(guidance.high_zar)}`)
    : null;

  return <p className="privacy-note" role="status">
    {range
      ? <><strong>Typical labour price in {guidance.area}:</strong> {range} per job.</>
      : guidance.hourly_zar !== null && <><strong>Catalogue labour rate for {guidance.area}:</strong> {money(guidance.hourly_zar)} per hour for standard-complexity work.</>}
    {" "}Guide only. Actual quotes depend on the work and any additional costs.
  </p>;
}
