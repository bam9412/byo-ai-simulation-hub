import type { MetadataRoute } from "next";

// PWA manifest, served by Next at /manifest.webmanifest (FIX-LIST item 4).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BYO-AI Hub",
    short_name: "BYO-AI Hub",
    description: "Self-hosted 3D hub with an offline crew",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#d7b89a",
    theme_color: "#d7b89a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
