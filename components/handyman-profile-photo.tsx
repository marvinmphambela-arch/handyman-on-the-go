"use client";

import { useEffect, useRef, useState } from "react";
import { UserRound, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export const handymanPhotoBucket = "handyman-profile-photos";

export const customerPhotoBucket = "customer-profile-photos";

export default function HandymanProfilePhoto({ path, onPhotoLoaded, preview = false, customer = false }: {
  path?: string | null;
  preview?: boolean;
  customer?: boolean;
  onPhotoLoaded?: (loaded: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    if (path) {
      void createClient().storage.from(customer ? customerPhotoBucket : handymanPhotoBucket).download(path).then(({ data }) => {
        if (!active) return;
        if (data) url = URL.createObjectURL(data);
        setImageUrl(url ?? null);
        onPhotoLoaded?.(Boolean(url));
      });
    }
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, onPhotoLoaded, customer]);

  const thumbnail = <span className="handyman-photo-thumbnail" aria-hidden="true">
    {imageUrl
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={imageUrl} alt="" width={52} height={52} onError={() => setImageUrl(null)} />
      : <UserRound size={25} />}
  </span>;

  if (!preview || !imageUrl) return thumbnail;

  return <>
    <button type="button" className="handyman-photo-trigger" aria-label={customer ? "Enlarge customer profile photo" : "Enlarge handyman profile photo"}
      aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      {thumbnail}
    </button>
    <dialog ref={dialog} className="handyman-photo-dialog" aria-label={customer ? "Customer profile photo" : "Handyman profile photo"}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="handyman-photo-content">
        <button type="button" className="handyman-photo-close" aria-label="Close photo preview"
          onClick={() => dialog.current?.close()}><X size={22} aria-hidden="true" /></button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt={customer ? "Customer profile photo" : "Handyman profile photo"} />
      </div>
    </dialog>
  </>;
}
