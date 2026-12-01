import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Handyman on the Go",
    short_name: "Handyman",
    start_url: "/account",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#142c40",
    icons: [192, 512].map(size => ({
      src: `/push-icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png"
    }))
  };
}
