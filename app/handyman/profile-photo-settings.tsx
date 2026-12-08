"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import HandymanProfilePhoto, { handymanPhotoBucket } from "@/components/handyman-profile-photo";
import { createClient } from "@/lib/supabase/client";

export default function ProfilePhotoSettings({ handymanId }: { handymanId: string }) {
  const router = useRouter();
  const path = `${handymanId}/profile`;
  const [revision, setRevision] = useState(0);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save(file: File | null) {
    if (file && (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5242880)) {
      setMessage("");
      setError("Choose a JPG, PNG or WebP up to 5 MB.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const storage = createClient().storage.from(handymanPhotoBucket);
      const result = file
        ? await storage.upload(path, file, { upsert: true, contentType: file.type, cacheControl: "0" })
        : await storage.remove([path]);
      if (result.error) throw result.error;
      setHasPhoto(Boolean(file));
      setRevision(value => value + 1);
      setMessage(file ? "Profile photo saved." : "Profile photo removed.");
      router.refresh();
    } catch {
      setError("We couldn’t update your profile photo. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="request-card">
    <h3>Profile photo</h3>
    <p className="form-hint">Upload a clear photo of your face before you send offers. Customers can see it on your offers and confirmed bookings.</p>
    <HandymanProfilePhoto key={revision} path={path} onPhotoLoaded={setHasPhoto} />
    <label className="field-label" htmlFor="handyman-profile-photo">{hasPhoto ? "Change photo" : "Choose a photo"}</label>
    <input id="handyman-profile-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void save(file);
      }} />
    {hasPhoto && <button type="button" className="btn btn-outline-dark" disabled={busy}
      onClick={() => void save(null)}>Remove photo</button>}
    {busy && <p role="status">Updating profile photo…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
