import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Handyman on the Go",
    short_name: "Handyman on the Go",
    start_url: "/account",
    display: "standalone",
    background_color: "#10283d",
    theme_color: "#142c40",
    icons: [192, 512].map(size => ({
      src: `/push-icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png"
    }))
  };
}
