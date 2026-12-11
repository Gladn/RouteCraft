import type { GeoPoint, RouteMatrix } from "../../route.types";
import { haversineDistanceMeters } from "./haversine";

export function buildCoordinateMatrix(points: readonly GeoPoint[]): RouteMatrix {
  return points.map((from) => points.map((to) => {
    const distance = haversineDistanceMeters(from, to);
    return { durationSeconds: distance, distanceMeters: distance };
  }));
}
