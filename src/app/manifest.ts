import type { MetadataRoute } from "next";

/** Makes COVE installable: Add to Home Screen on iPhone, Install on Android. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "COVE",
    short_name: "COVE",
    description: "A private space for your family.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f3f8fd",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
