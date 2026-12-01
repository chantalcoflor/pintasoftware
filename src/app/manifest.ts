import type { MetadataRoute } from "next";

import { company } from "@/config/company";

/** Installable app for employees on phones (Stage 12). Opens on the employee portal. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/me",
    name: company.productTagline,
    short_name: "Pinta",
    description: `Pinta for ${company.shortName} employees: clock in, today's job, leave and payslips.`,
    start_url: "/me",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#fbf8f3",
    theme_color: "#fd6600",
    lang: "en-PH",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Clock in or out", url: "/me", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "My jobs", url: "/me/jobs", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "File leave", url: "/me/leave/new", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
