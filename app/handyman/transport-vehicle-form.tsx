"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type VehicleProfile = {
  vehicle_type: string;
  make_model: string;
  payload_kg: number;
  crew_size: number;
  registration: string;
  photo_path: string;
};

const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export default function TransportVehicleForm({ handymanId, profile }: {
  handymanId: string;
  profile: VehicleProfile | null;
}) {
  const [photoPath, setPhotoPath] = useState(profile?.photo_path ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const photo = values.get("photo");
    const registration = String(values.get("registration") ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9 -]{1,19}$/.test(registration)) {
      setError("Enter a valid registration using letters, digits, spaces or hyphens.");
      return;
    }
    if (!(photo instanceof File && photo.size) && !photoPath) {
      setError("Add a photo showing your vehicle and its load area.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      let path = photoPath;
      if (photo instanceof File && photo.size) {
        const extension = extensions[photo.type];
        if (!extension || photo.size > 5 * 1024 * 1024) {
          setError("Use a JPG, PNG or WebP vehicle photo of up to 5 MB.");
          return;
        }
        path = `${handymanId}/${crypto.randomUUID()}.${extension}`;
        const upload = await supabase.storage.from("transport-vehicle-photos").upload(path, photo);
        if (upload.error) {
          setError("Could not upload the photo. Please try again.");
          return;
        }
      }
      const { error: saveError } = await supabase.rpc("save_transport_vehicle_profile", {
        p_vehicle_type: values.get("vehicleType"),
        p_make_model: String(values.get("makeModel") ?? "").trim(),
        p_payload_kg: Number(values.get("payload")),
        p_crew_size: Number(values.get("crew")),
        p_registration: registration,
        p_photo_path: path,
      });
      if (saveError) {
        setError("Could not save the vehicle. Check the details and try again.");
        return;
      }
      setPhotoPath(path);
      const input = form.elements.namedItem("photo");
      if (input instanceof HTMLInputElement) input.value = "";
      setNotice("Vehicle profile saved.");
    } catch {
      setError("Could not save the vehicle. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return <form className="request-card form-step" id="transport-vehicle" onSubmit={save}>
    <h3>Vehicle profile</h3>
    <label className="field-label" htmlFor="vehicle-type">Vehicle type</label>
    <select className="choice-select" id="vehicle-type" name="vehicleType" defaultValue={profile?.vehicle_type ?? "Bakkie"}>
      <option>Bakkie</option><option>Van</option><option>Truck</option>
    </select>
    <label className="field-label" htmlFor="vehicle-model">Make and model</label>
    <input id="vehicle-model" name="makeModel" defaultValue={profile?.make_model} minLength={2} maxLength={80} required />
    <label className="field-label" htmlFor="vehicle-payload">Approximate payload (kg)</label>
    <input id="vehicle-payload" name="payload" type="number" min={1} max={40000} defaultValue={profile?.payload_kg} required />
    <label className="field-label" htmlFor="vehicle-crew">Crew size, including you</label>
    <input id="vehicle-crew" name="crew" type="number" min={1} max={50} defaultValue={profile?.crew_size ?? 1} required />
    <label className="field-label" htmlFor="vehicle-registration">Registration number</label>
    <input id="vehicle-registration" name="registration" defaultValue={profile?.registration} maxLength={20} required />
    <p className="form-hint">The booked customer and HGO admins can see the full registration.</p>
    <label className="field-label" htmlFor="vehicle-photo">{photoPath ? "Replace vehicle photo" : "Vehicle photo"}</label>
    <input id="vehicle-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required={!photoPath} />
    <p className="form-hint">Show the vehicle and load area. Blur the plate or keep it out of frame because customers see this photo on offers.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-hint" role="status">{notice}</p>}
    <button className="btn btn-orange" type="submit" disabled={saving}>{saving ? "Saving…" : "Save vehicle"}</button>
  </form>;
}
