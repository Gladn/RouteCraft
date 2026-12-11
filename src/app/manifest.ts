import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RouteCraft — маршруты и поездки",
    short_name: "RouteCraft",
    description: "Планирование и выполнение многоадресных маршрутов.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#171817",
    theme_color: "#171817",
    lang: "ru",
    orientation: "any",
    icons: [
      {
        src: "/icons/routecraft-icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/routecraft-maskable.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
