"use client";

import { useEffect, useId, useRef, useState } from "react";

export default function GuidedCamera({ kind, title, square = false, onCapture, onClose }: {
  kind: "selfie" | "identity";
  title: string;
  square?: boolean;
  onCapture: (photo: File) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const hintId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const activeCapture = useRef(true);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    return () => { activeCapture.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | undefined;
    activeCapture.current = true;
    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: kind === "selfie" ? "user" : "environment" }
        });
        if (cancelled || !video.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (!cancelled) setReady(true);
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (!cancelled) setError("Camera access is unavailable. Check your browser permissions or choose a photo from your device.");
      }
    }
    void startCamera();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach(track => track.stop());
    };
  }, [kind]);

  async function capture() {
    const frame = video.current;
    if (!frame?.videoWidth || !frame.videoHeight || capturing) return;
    setCapturing(true);
    setError("");
    try {
      const { videoWidth, videoHeight } = frame;
      const shorterSide = Math.min(videoWidth, videoHeight);
      const width = square ? shorterSide : videoWidth;
      const height = square ? shorterSide : videoHeight;
      const scale = Math.min(1, 1600 / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error();
      if (kind === "selfie") {
        context.translate(canvas.width, 0);
        context.scale(-1, 1);
      }
      context.drawImage(frame, (videoWidth - width) / 2, (videoHeight - height) / 2,
        width, height, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob || blob.type !== "image/jpeg") throw new Error();
      if (activeCapture.current) onCapture(new File([blob], `hgo-${kind}.jpg`, { type: "image/jpeg" }));
    } catch {
      if (activeCapture.current) setError("We couldn’t capture the photo. Please try again.");
    } finally {
      if (activeCapture.current) setCapturing(false);
    }
  }

  return <dialog ref={dialog} className="guided-camera" aria-labelledby={titleId} aria-describedby={hintId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <h2 id={titleId}>{title}</h2>
    <p id={hintId}>{kind === "selfie"
      ? "Keep the camera at eye level. Centre your face in the oval, look straight ahead and use good lighting."
      : "Fit the whole card or document page inside the rectangle. Avoid shadows and reflections."}</p>
    <div className={square ? "camera-view square" : "camera-view"}>
      <video ref={video} className={kind === "selfie" ? "mirror" : undefined} autoPlay muted playsInline aria-hidden="true" />
      {ready && <div className={kind === "selfie" ? "face-guide" : "id-guide"} aria-hidden="true" />}
      {!ready && !error && <span className="camera-opening" role="status">Opening camera…</span>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="button-row">
      <button className="btn btn-outline-dark" type="button" onClick={onClose}>Cancel</button>
      <button className="btn btn-orange" type="button" disabled={!ready || capturing} onClick={() => void capture()}>Capture photo</button>
    </div>
    <style jsx>{`
      .guided-camera{width:min(calc(100% - 32px),460px);max-height:calc(100% - 32px);margin:auto;padding:20px;border:0;border-radius:16px;overflow:auto;color:#10283d;background:#fff}
      .guided-camera::backdrop{background:rgba(8,20,38,.78)}
      h2{margin:0} p{margin:10px 0}
      .camera-view{position:relative;display:grid;place-items:center;aspect-ratio:4/3;background:#101827;border-radius:12px;overflow:hidden}
      .camera-view.square{aspect-ratio:1}
      video{position:absolute;width:100%;height:100%;object-fit:cover}
      video.mirror{transform:scaleX(-1)}
      .face-guide,.id-guide{position:absolute;border:3px solid white;box-shadow:0 0 0 999px rgba(0,0,0,.33);pointer-events:none}
      .face-guide{width:57%;height:76%;border-radius:50%}
      .id-guide{width:86%;aspect-ratio:1.586;border-radius:12px}
      .camera-opening{position:relative;color:white}
      .button-row{justify-content:flex-end;margin-top:16px}
    `}</style>
  </dialog>;
}
