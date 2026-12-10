"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstallHgo({ className, showIcon = false }: { className: string; showIcon?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const prompt = useRef<InstallPromptEvent | null>(null);
  const titleId = useId();
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<"apple" | "android" | "other" | null>(null);
  const [promptAvailable, setPromptAvailable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const apple = /iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1);
    setPlatform(apple ? "apple" : /Android/i.test(navigator.userAgent) ? "android" : "other");
    setInstalled(standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));

    function capturePrompt(event: Event) {
      event.preventDefault();
      prompt.current = event as InstallPromptEvent;
      setPromptAvailable(true);
    }
    function markInstalled() {
      prompt.current = null;
      dialog.current?.close();
      setInstalled(true);
    }
    function checkDisplayMode() {
      if (standalone.matches) markInstalled();
    }
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", markInstalled);
    standalone.addEventListener("change", checkDisplayMode);
    if ("serviceWorker" in navigator) {
      // Reuse the existing worker without requesting notification permission.
      void navigator.serviceWorker.register("/push-sw.js").catch(() => {});
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", markInstalled);
      standalone.removeEventListener("change", checkDisplayMode);
    };
  }, []);

  async function install() {
    const pending = prompt.current;
    if (!pending) {
      if (platform !== "android") dialog.current?.showModal();
      return;
    }
    prompt.current = null;
    setPromptAvailable(false);
    setBusy(true);
    try {
      const choice = await pending.prompt();
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      if (platform !== "android") dialog.current?.showModal();
    } finally {
      setBusy(false);
    }
  }

  if (installed || !platform || (platform === "android" && !promptAvailable && !busy)) return null;

  return <>
    <button type="button" className={className} onClick={install} disabled={busy}>{showIcon && <Download size={17} aria-hidden="true" />}Install HGO</button>
    {platform !== "android" && <dialog ref={dialog} className="install-hgo-dialog" aria-labelledby={titleId}>
      <h2 id={titleId}>Install Handyman on the Go</h2>
      {platform === "apple" ? <ol>
        <li>Open this site in Safari and tap <strong>Share</strong>.</li>
        <li>Tap <strong>Add to Home Screen</strong>. If needed, scroll down to find it.</li>
        <li>Turn on <strong>Open as Web App</strong> if it appears, then tap <strong>Add</strong>.</li>
      </ol> : <p>Open your browser menu and look for <strong>Install app</strong> or <strong>Add to Home screen</strong>. If your browser doesn’t offer installation, you can keep using this website.</p>}
      <form method="dialog"><button type="submit" className="btn btn-navy">Done</button></form>
    </dialog>}
  </>;
}
