"use client";

import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export const handymanPhotoBucket = "handyman-profile-photos";

export default function HandymanProfilePhoto({ path, onPhotoLoaded }: {
  path?: string | null;
  onPhotoLoaded?: (loaded: boolean) => void;
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let url: string | undefined;
    if (path) {
      void createClient().storage.from(handymanPhotoBucket).download(path).then(({ data }) => {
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
  }, [path, onPhotoLoaded]);

  return <span aria-hidden="true" style={{
    display: "inline-grid", placeItems: "center", flex: "0 0 52px", width: 52, height: 52,
    borderRadius: "50%", overflow: "hidden", background: "#edf3f7", color: "#37556a"
  }}>
    {imageUrl
      // Private photos are loaded as local object URLs.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={imageUrl} alt="" width={52} height={52} style={{ objectFit: "cover" }} onError={() => setImageUrl(null)} />
      : <UserRound size={25} />}
  </span>;
}
