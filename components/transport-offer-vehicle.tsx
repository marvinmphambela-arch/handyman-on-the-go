"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Vehicle = {
  offer_id: string;
  vehicle_type: string;
  make_model: string;
  payload_kg: number;
  crew_size: number;
  registration: string | null;
  photo_path: string;
  loading_included: boolean;
  disposal_included: boolean | null;
  photoUrl: string | null;
};

export default function TransportOfferVehicle({ offerId, jobId, revision }: {
  offerId?: string;
  jobId?: string;
  revision?: string;
}) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = createClient();
      const { data } = await supabase.rpc("get_transport_offer_vehicles", {
        p_offer_id: offerId ?? null,
        p_job_id: jobId ?? null,
      });
      if (!active || !data) return;
      const rows = await Promise.all((data as Vehicle[]).map(async vehicle => {
        const { data: photo } = await supabase.storage.from("transport-vehicle-photos")
          .createSignedUrl(vehicle.photo_path, 300);
        return { ...vehicle, photoUrl: photo?.signedUrl ?? null };
      }));
      if (active) setVehicles(rows);
    }
    void load();
    return () => { active = false; };
  }, [offerId, jobId, revision]);

  return vehicles.map(vehicle => <section className="review-row" key={vehicle.offer_id}>
    <h5>Vehicle and crew</h5>
    {vehicle.photoUrl && <Image src={vehicle.photoUrl} alt={vehicle.make_model + " vehicle"} width={240} height={160}
      unoptimized style={{ maxWidth: "100%", height: "auto", borderRadius: 8 }} />}
    <p><strong>{vehicle.vehicle_type} · {vehicle.make_model}</strong></p>
    <p>Approx. payload {vehicle.payload_kg.toLocaleString("en-ZA")} kg · Crew of {vehicle.crew_size}</p>
    <p>Loading help {vehicle.loading_included ? "included" : "excluded"}
      {vehicle.disposal_included !== null && ` · Lawful disposal ${vehicle.disposal_included ? "included" : "excluded"}`}</p>
    {vehicle.registration && <p>Registration <strong>{vehicle.registration}</strong></p>}
  </section>);
}
