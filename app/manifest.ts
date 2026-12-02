import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "Amphora · Safer borrowing on Hyperliquid",
    short_name: "Amphora",
    description: "Borrow at the best rate across the Hyperliquid stack, hedge funding and bridge to Elysium, from your own wallet.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F7FAFA",
    theme_color: "#F7FAFA",
    categories: ["finance"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ],
    shortcuts: [
      { name: "Borrow", url: "/app/borrow", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Swap", url: "/app/swap", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Elysium bridge", url: "/app/elysium", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] }
    ]
  };
}
