"use client";

import Link from "next/link";
import { useState } from "react";
import GuidedCamera from "@/components/guided-camera";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

type CaptureKind = "selfie" | "identity";

export default function VerificationUpload({ handymanId, existingStatus }: { handymanId: string; existingStatus: string | null }) {
  const router = useRouter();
  const [idDocument, setIdDocument] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [captureKind, setCaptureKind] = useState<CaptureKind | null>(null);
  const alreadySubmitted = existingStatus !== null;

  function validate(file: File | null, label: string) {
    if (!file) return label + " is required.";
    if (!ACCEPTED_TYPES.includes(file.type)) return label + " must be a PDF, JPG, PNG or WebP file.";
    if (file.size > MAX_FILE_SIZE) return label + " must be 10 MB or smaller.";
    return "";
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const idError = validate(idDocument, "Your identity document");
    const selfieError = validate(selfie, "Your verification selfie");
    if (idError || selfieError) { setError(idError || selfieError); return; }

    setBusy(true); setError(""); setMessage("");
    const supabase = createClient();
    const stamp = Date.now();
    const idPath = handymanId + "/identity-" + stamp + "-" + idDocument!.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    const selfiePath = handymanId + "/selfie-" + stamp + "-" + selfie!.name.replace(/[^a-zA-Z0-9._-]/g, "-");

    const idUpload = await supabase.storage.from("handyman-verification").upload(idPath, idDocument!, { upsert: false });
    if (idUpload.error) { setError("We could not upload your identity document: " + idUpload.error.message); setBusy(false); return; }

    const selfieUpload = await supabase.storage.from("handyman-verification").upload(selfiePath, selfie!, { upsert: false });
    if (selfieUpload.error) {
      await supabase.storage.from("handyman-verification").remove([idPath]);
      setError("We could not upload your selfie: " + selfieUpload.error.message);
      setBusy(false); return;
    }

    const { error: saveError } = await supabase.rpc("submit_handyman_verification", {
      p_id_document_path: idPath,
      p_selfie_path: selfiePath
    });

    if (saveError) {
      await supabase.storage.from("handyman-verification").remove([idPath, selfiePath]);
      setError("Your files uploaded, but the submission could not be saved. Please contact support. " + saveError.message);
    } else {
      setMessage("Your verification is under review.");
      setIdDocument(null); setSelfie(null); router.refresh();
    }
    setBusy(false);
  }

  if (alreadySubmitted) {
    const label = existingStatus === "approved" ? "Your verification is approved." : existingStatus === "rejected" ? "Your previous submission was not approved." : "Your verification is under review.";
    return <section className="request-card"><div className="eyebrow">IDENTITY VERIFICATION</div><h2>Verification submission</h2><p>{label}</p>{existingStatus === "rejected" && <p>You can <Link href="/support">ask HGO Support to review the decision</Link> within 30 days of receiving it.</p>}<p className="form-hint">Your identity document and selfie are stored in private storage. Only authorised administrators can access them. See the <Link href="/policies#privacy">Privacy Policy</Link>.</p></section>;
  }

  const cameraTitle = captureKind === "selfie" ? "Take your verification selfie" : "Photograph your ID";
  return <>
    <form className="request-card form-step" onSubmit={submit}>
      <div className="eyebrow">IDENTITY VERIFICATION</div>
      <h2>Submit your verification</h2>
      <p>Use the guided camera or upload clear images from your device.</p>

      <section className="verification-capture-card">
        <div className="verification-capture-heading"><div><div className="eyebrow">STEP 1</div><h3>Identity document</h3></div><span aria-hidden="true">▤</span></div>
        <p>Place your South African ID inside the frame. Make sure all four corners and the details are visible, with no glare.</p>
        <button className="btn btn-dark" type="button" onClick={() => setCaptureKind("identity")}>Open ID camera</button>
        <label className="field-label" htmlFor="verification-id">Or upload from device</label>
        <input id="verification-id" type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={e=>setIdDocument(e.target.files?.[0] ?? null)} />
        <p className="form-hint">{idDocument ? "Selected: " + idDocument.name : "Accepted: PDF, JPG, PNG or WebP. Maximum 10 MB."}</p>
      </section>

      <section className="verification-capture-card">
        <div className="verification-capture-heading"><div><div className="eyebrow">STEP 2</div><h3>Verification selfie</h3></div><span aria-hidden="true">◎</span></div>
        <p>Look directly at the camera, remove sunglasses and keep your face inside the oval guide.</p>
        <button className="btn btn-dark" type="button" onClick={() => setCaptureKind("selfie")}>Open selfie camera</button>
        <label className="field-label" htmlFor="verification-selfie">Or upload from device</label>
        <input id="verification-selfie" type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setSelfie(e.target.files?.[0] ?? null)} />
        <p className="form-hint">{selfie ? "Selected: " + selfie.name : "Use a recent, clear photo showing your face. Maximum 10 MB."}</p>
      </section>

      <p className="form-hint">Your files are stored privately for identity review by authorised HGO administrators. See the <Link href="/policies#privacy">Privacy Policy</Link> for information about retention and deletion requests.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="privacy-note" role="status">{message}</p>}
      <button className="btn btn-orange" type="submit" disabled={busy}>{busy ? "Submitting securely..." : "Submit verification"}</button>
    </form>

    {captureKind && <GuidedCamera kind={captureKind} title={cameraTitle} onClose={() => setCaptureKind(null)}
      onCapture={photo => {
        if (captureKind === "selfie") setSelfie(photo);
        else setIdDocument(photo);
        setCaptureKind(null);
      }} />}
    <style jsx>{`
      .verification-capture-card{border:1px solid #dce4ef;border-radius:16px;padding:20px;margin:20px 0;background:#f8fafc}
      .verification-capture-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
      .verification-capture-heading h3{margin:4px 0 8px}.verification-capture-heading>span{font-size:28px;color:#174a83}
      .verification-capture-card>p{margin:8px 0 14px}.verification-capture-card .btn{margin-bottom:20px}
      .verification-capture-card input{display:block;width:100%;max-width:100%}
    `}</style>
  </>;
}
