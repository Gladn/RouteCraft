import { splitRouteIntoLegCoordinates } from "@/domain/trip/route-legs";

export type MapPosition = [number, number];

/**
 * Splits an OSRM overview polyline at its ordered waypoints. The forward-only
 * lookup is important for routes that cross the same street more than once.
 */
export function splitRouteGeometry(
  route: MapPosition[],
  orderedWaypoints: MapPosition[],
): MapPosition[][] {
  const toLonLat = ([lat, lon]: MapPosition): [number, number] => [lon, lat];
  const toLatLon = ([lon, lat]: [number, number]): MapPosition => [lat, lon];
  return splitRouteIntoLegCoordinates(
    route.map(toLonLat),
    orderedWaypoints.map(toLonLat),
  ).map((leg) => leg.map(toLatLon));
}
