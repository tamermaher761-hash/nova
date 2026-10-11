import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Oplex — مساعدك الشخصي",
    short_name: "Oplex",
    description: "مساعد شخصي ذكي بينظّم مواعيدك ومهامك وأهدافك وبيذكّرك فيها.",
    lang: "ar",
    dir: "rtl",
    start_url: "/chat",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any", // a phone in portrait, a laptop window as wide as you like
    background_color: "#09090a",
    theme_color: "#09090a",
    categories: ["productivity", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "احكي لـ Oplex", url: "/chat", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "التقويم", url: "/calendar" },
    ],
  };
}
