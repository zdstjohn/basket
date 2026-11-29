import type { MetadataRoute } from "next";
import { THEME_COLOR } from "@/lib/look";

export default function manifest(): MetadataRoute.Manifest {
  return {
    // The app's identity once installed; the same as start_url, so it stays put if start_url ever changes.
    id: "/week",
    name: "Basket",
    short_name: "Basket",
    description: "Family meal planning and grocery ordering.",
    display: "standalone",
    start_url: "/week",
    scope: "/",
    theme_color: THEME_COLOR.light,
    background_color: THEME_COLOR.light,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
