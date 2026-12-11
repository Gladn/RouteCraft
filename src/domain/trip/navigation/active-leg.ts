import { createRouteTrackingModel, trackRoutePosition } from "./route-tracker";
import type { RouteLeg } from "../route-legs";
import type { DriverPosition } from "../types";

export function remainingActiveLegGeometry(
  leg: RouteLeg | null,
  position: DriverPosition | undefined,
  locationIsLive: boolean,
): [number, number][] {
  if (!leg) return [];
  if (!position || !locationIsLive) return leg.geometry.coordinates;
  const model = createRouteTrackingModel(
    leg.geometry.coordinates,
    leg.distanceMeters,
    leg.durationSeconds,
    leg.navigationSteps,
  );
  if (!model) return leg.geometry.coordinates;
  const tracked = trackRoutePosition(model, position);
  return tracked.isOffRoute ? leg.geometry.coordinates : tracked.remainingGeometry;
}

export function routeGeometryAfterLeg(legs: RouteLeg[], legId: string | undefined): [number, number][] {
  const activeIndex = legId ? legs.findIndex((leg) => leg.id === legId) : -1;
  if (activeIndex < 0) return [];
  return legs.slice(activeIndex + 1).flatMap((leg, index) => (
    index ? leg.geometry.coordinates.slice(1) : leg.geometry.coordinates
  ));
}

export function nextLegFocusCoordinates(options: {
  geometry: [number, number][];
  nextStop?: { lon: number; lat: number } | null;
  gps?: { lon: number; lat: number } | null;
}): [number, number][] {
  return [
    ...options.geometry,
    ...(options.nextStop ? [[options.nextStop.lon, options.nextStop.lat] as [number, number]] : []),
    ...(options.gps ? [[options.gps.lon, options.gps.lat] as [number, number]] : []),
  ];
}
