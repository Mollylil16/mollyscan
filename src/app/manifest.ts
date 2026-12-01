import type { MetadataRoute } from "next";

/** Rend MollyScan installable (« Ajouter à l'écran d'accueil ») et l'ouvre en plein écran comme une app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MollyScan — Billetterie & contrôle d'accès",
    short_name: "MollyScan",
    description: "Créez vos tickets QR, imprimez-les et scannez-les au portail.",
    lang: "fr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0B0B12",
    theme_color: "#0B0B12",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Scanner les tickets", short_name: "Scanner", url: "/scan" },
      { name: "Mes événements", short_name: "Événements", url: "/tableau-de-bord" },
    ],
  };
}
