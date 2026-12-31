import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Handyman on the Go",
    short_name: "HGO",
    start_url: "/account",
    display: "standalone",
    background_color: "#052a41",
    theme_color: "#052a41",
    icons: [192, 512].map(size => ({
      src: `/hgo-home-${size}.png?v=2`,
      sizes: `${size}x${size}`,
      type: "image/png"
    }))
  };
}
