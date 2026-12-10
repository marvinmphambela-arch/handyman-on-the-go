"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import HandymanProfilePhoto, { handymanPhotoBucket } from "@/components/handyman-profile-photo";
import GuidedCamera from "@/components/guided-camera";
import { createClient } from "@/lib/supabase/client";

export default function ProfilePhotoSettings({ handymanId }: { handymanId: string }) {
  const router = useRouter();
  const [cameraOpen, setCameraOpen] = useState(false);
  const path = `${handymanId}/profile`;
  const [revision, setRevision] = useState(0);
  const [hasPhoto, setHasPhoto] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!draft) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(draft);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [draft]);

  function choosePhoto(file: File) {
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5242880) {
      setError("Choose a JPG, PNG or WebP up to 5 MB.");
      return;
    }
    setDraft(file);
  }

  async function save() {
    if (!draft || busy || hasPhoto !== false) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: uploadError } = await createClient().storage.from(handymanPhotoBucket)
        .upload(path, draft, { upsert: false, contentType: draft.type, cacheControl: "0" });
      if (uploadError) throw uploadError;
      setHasPhoto(true);
      setDraft(null);
      setRevision(value => value + 1);
      setMessage("Profile photo confirmed and saved.");
      router.refresh();
    } catch {
      setError("We couldn’t save your photo. If you already have a saved profile photo, contact support to change it.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="request-card">
    <h3>Profile photo</h3>
    <p className="form-hint">Take or upload a clear photo of your face before you send offers. Customers can see it on your offers and confirmed bookings.</p>
    <HandymanProfilePhoto key={revision} path={path} onPhotoLoaded={setHasPhoto} />
    {hasPhoto === true && <p>Your profile photo is locked. <Link href="/support">Contact support to change it</Link>.</p>}
    {hasPhoto === false && <>
      <label className="field-label" htmlFor="handyman-profile-photo">Choose a photo</label>
      <input id="handyman-profile-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) choosePhoto(file);
        }} />
      <div className="button-row">
        <button type="button" className="btn btn-outline-dark" disabled={busy}
          onClick={() => setCameraOpen(true)}>Open camera for selfie</button>
      </div>
      {draft && <div className="review-summary">
        <h4>Review your profile photo</h4>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {previewUrl && <img src={previewUrl} alt="Profile photo preview" width={120} height={120}
          style={{ objectFit: "cover", borderRadius: 12 }} />}
        <p>Once confirmed, you’ll need to contact support to change this photo.</p>
        <div className="button-row">
          <button type="button" className="btn btn-orange" disabled={busy} onClick={() => void save()}>Confirm profile photo</button>
          <button type="button" className="btn btn-outline-dark" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
        </div>
      </div>}
    </>}
    {cameraOpen && <GuidedCamera kind="selfie" title="Take your profile selfie" square
      onClose={() => setCameraOpen(false)} onCapture={photo => {
        setCameraOpen(false);
        choosePhoto(photo);
      }} />}
    {busy && <p role="status">Updating profile photo…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
