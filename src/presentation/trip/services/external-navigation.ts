import type { GeoPoint } from "@/domain/route/route.types";

export type ExternalNavigatorLink = {
  id: "yandex" | "google";
  label: string;
  href: string;
};

export function getExternalNavigatorLinks(destination: GeoPoint): ExternalNavigatorLink[] {
  const coordinate = `${destination.lat},${destination.lon}`;
  const yandex = new URL("https://yandex.ru/maps/");
  yandex.searchParams.set("mode", "routes");
  yandex.searchParams.set("rtext", `~${coordinate}`);
  yandex.searchParams.set("rtt", "auto");

  const google = new URL("https://www.google.com/maps/dir/");
  google.searchParams.set("api", "1");
  google.searchParams.set("destination", coordinate);
  google.searchParams.set("travelmode", "driving");
  google.searchParams.set("dir_action", "navigate");

  return [
    { id: "yandex", label: "Яндекс Карты", href: yandex.toString() },
    { id: "google", label: "Google Maps", href: google.toString() },
  ];
}

