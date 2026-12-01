"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Guidance = { low_zar: number | null; high_zar: number | null; hourly_zar: number | null; area: string };

export default function FairPriceGuidance({ service, city, suburb, urgency }: {
  service: string; city: string; suburb: string | null; urgency: string;
}) {
  const [guidance, setGuidance] = useState<Guidance | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data } = await createClient().rpc("get_fairprice_labour_guidance", {
        p_service: service, p_city: city, p_suburb: suburb, p_urgency: urgency
      }).maybeSingle();
      if (active) setGuidance(data as Guidance | null);
    }
    if (service && city.trim()) void load();
    return () => { active = false; };
  }, [service, city, suburb, urgency]);

  if (!guidance) return null;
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
