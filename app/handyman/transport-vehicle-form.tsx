"use client";

import { useState } from "react";
import { prepareCameraPhoto } from "@/lib/prepare-camera-photo";
import { vehiclePhotoAngles, vehicleTypes } from "@/lib/transport-services";
import { createClient } from "@/lib/supabase/client";

export type VehicleProfile = {
  vehicle_type: string;
  make_model: string;
  payload_kg: number;
  crew_size: number;
  registration: string;
  photo_paths: string[] | null;
};

export default function TransportVehicleForm({ handymanId, profile }: {
  handymanId: string;
  profile: VehicleProfile | null;
}) {
  const [photoPaths, setPhotoPaths] = useState(profile?.photo_paths ?? []);
  const [chosenPhotos, setChosenPhotos] = useState<(File | null)[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const registration = String(values.get("registration") ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9 -]{1,19}$/.test(registration)) {
      setError("Enter a valid registration using letters, digits, spaces or hyphens.");
      return;
    }
    const missingAngle = vehiclePhotoAngles.find((_, index) => !chosenPhotos[index] && !photoPaths[index]);
    if (missingAngle) {
      setError(`Add the ${missingAngle.toLowerCase()} photo before saving.`);
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const paths = await Promise.all(vehiclePhotoAngles.map(async (angle, index) => {
        const file = chosenPhotos[index];
        if (!file) return photoPaths[index];

        let photo: File;
        try {
          photo = await prepareCameraPhoto(file);
        } catch {
          throw new Error(`Could not read the ${angle.toLowerCase()} photo. Try a JPG, PNG or WebP image.`);
        }
        if (photo.size > 5 * 1024 * 1024) throw new Error(`The ${angle.toLowerCase()} photo is too large.`);
        const path = `${handymanId}/${crypto.randomUUID()}.jpg`;
        const { error: uploadError } = await supabase.storage.from("transport-vehicle-photos").upload(path, photo);
        if (uploadError) throw new Error(`Could not upload the ${angle.toLowerCase()} photo. Please try again.`);
        return path;
      }));
      const { error: saveError } = await supabase.rpc("save_transport_vehicle_profile", {
        p_vehicle_type: values.get("vehicleType"),
        p_make_model: String(values.get("makeModel") ?? "").trim(),
        p_payload_kg: Number(values.get("payload")),
        p_crew_size: Number(values.get("crew")),
        p_registration: registration,
        p_photo_paths: paths,
      });
      if (saveError) {
        setError("Could not save the vehicle. Check the details and try again.");
        return;
      }
      setPhotoPaths(paths);
      setChosenPhotos([]);
      setNotice("Vehicle profile saved.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the vehicle. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return <form className="request-card form-step" id="transport-vehicle" onSubmit={save}>
    <h3>Vehicle profile</h3>
    <fieldset className="choice-fieldset" disabled={saving}>
      <legend className="field-label">Vehicle type</legend>
      <div className="choice-grid">
        {vehicleTypes.map(type => <label className="choice-option" key={type.value}>
          <input type="radio" name="vehicleType" value={type.value}
            defaultChecked={type.value === (profile?.vehicle_type ?? "Bakkie")} required />
          <svg viewBox="0 0 32 22" width="32" height="22" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={type.outline} />
            <circle cx="10" cy="16" r="3" />
            <circle cx="24" cy="16" r="3" />
          </svg>
          <span>{type.label}</span>
        </label>)}
      </div>
    </fieldset>
    <label className="field-label" htmlFor="vehicle-model">Make and model</label>
    <input id="vehicle-model" name="makeModel" defaultValue={profile?.make_model} minLength={2} maxLength={80} required />
    <label className="field-label" htmlFor="vehicle-payload">Approximate payload (kg)</label>
    <input id="vehicle-payload" name="payload" type="number" min={1} max={40000} defaultValue={profile?.payload_kg} required />
    <label className="field-label" htmlFor="vehicle-crew">Crew size, including you</label>
    <input id="vehicle-crew" name="crew" type="number" min={1} max={50} defaultValue={profile?.crew_size ?? 1} required />
    <label className="field-label" htmlFor="vehicle-registration">Registration number</label>
    <input id="vehicle-registration" name="registration" defaultValue={profile?.registration} maxLength={20} required />
    <p className="form-hint">The booked customer and HGO admins can see the full registration.</p>
    <fieldset className="choice-fieldset" disabled={saving}>
      <legend className="field-label">Vehicle photos</legend>
      <p className="form-hint">Show all four views. Cover the registration plates before taking photos, or blur them before uploading. Customers see these photos on offers.</p>
      {vehiclePhotoAngles.map((angle, index) => {
        function choose(event: React.ChangeEvent<HTMLInputElement>) {
          const file = event.target.files?.[0];
          if (file) {
            setChosenPhotos(current => vehiclePhotoAngles.map((_, slot) => slot === index ? file : current[slot] ?? null));
            setError("");
            setNotice("");
          }
          event.target.value = "";
        }
        return <div className="review-row" key={angle}>
          <strong>{angle}</strong>
          <p className="form-hint">{chosenPhotos[index]?.name ?? (photoPaths[index] ? "Photo saved" : "Photo required")}</p>
          <div className="button-row">
            <label className="btn btn-outline-dark" htmlFor={`vehicle-camera-${index}`}>Take photo</label>
            <input id={`vehicle-camera-${index}`} type="file" accept="image/*" capture="environment"
              onChange={choose} className="visually-hidden" aria-label={`Take ${angle.toLowerCase()} vehicle photo`} />
            <label className="btn btn-outline-dark" htmlFor={`vehicle-upload-${index}`}>Upload photo</label>
            <input id={`vehicle-upload-${index}`} type="file" accept="image/jpeg,image/png,image/webp"
              onChange={choose} className="visually-hidden" aria-label={`Upload ${angle.toLowerCase()} vehicle photo`} />
          </div>
        </div>;
      })}
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-hint" role="status">{notice}</p>}
    <button className="btn btn-orange" type="submit" disabled={saving}>{saving ? "Saving…" : "Save vehicle"}</button>
  </form>;
}
