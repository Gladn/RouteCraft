import { haversineDistanceMeters } from "@/domain/route/optimization/fast/haversine";
import type { GeoPoint, RouteNavigationStep } from "@/domain/route/route.types";

export type RouteCoordinate = [longitude: number, latitude: number];

export type RouteLeg = {
  id: string;
  fromStopId: string;
  toStopId: string;
  geometry: { type: "LineString"; coordinates: RouteCoordinate[] };
  distanceMeters: number;
  durationSeconds: number;
  navigationSteps?: RouteNavigationStep[];
};

export type RouteLegWaypoint = {
  id: string;
  coordinates: GeoPoint;
};

function squaredDistance(left: RouteCoordinate, right: RouteCoordinate): number {
  const lon = left[0] - right[0];
  const lat = left[1] - right[1];
  return lon * lon + lat * lat;
}

function nearestForwardIndex(
  route: RouteCoordinate[],
  waypoint: RouteCoordinate,
  fromIndex: number,
  toIndex: number,
): number {
  let nearestIndex = fromIndex;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (let index = fromIndex; index <= toIndex; index += 1) {
    const distance = squaredDistance(route[index], waypoint);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  }
  return nearestIndex;
}

export function splitRouteIntoLegCoordinates(
  route: RouteCoordinate[],
  orderedWaypoints: RouteCoordinate[],
): RouteCoordinate[][] {
  if (route.length < 2) return [];
  if (orderedWaypoints.length < 2) return [route];
  const indexes = [0];
  let previousIndex = 0;
  for (let waypointIndex = 1; waypointIndex < orderedWaypoints.length - 1; waypointIndex += 1) {
    const remainingBoundaries = orderedWaypoints.length - waypointIndex - 1;
    const lastCandidate = Math.max(previousIndex, route.length - 1 - remainingBoundaries);
    const index = nearestForwardIndex(route, orderedWaypoints[waypointIndex], previousIndex, lastCandidate);
    indexes.push(index);
    previousIndex = index;
  }
  indexes.push(route.length - 1);
  return indexes.slice(0, -1).map((startIndex, legIndex) => {
    const endIndex = indexes[legIndex + 1];
    return endIndex === startIndex
      ? [route[startIndex], route[startIndex]]
      : route.slice(startIndex, endIndex + 1);
  });
}

function geometryLength(coordinates: RouteCoordinate[]): number {
  return coordinates.slice(0, -1).reduce((total, coordinate, index) => total + haversineDistanceMeters(
    { lon: coordinate[0], lat: coordinate[1] },
    { lon: coordinates[index + 1][0], lat: coordinates[index + 1][1] },
  ), 0);
}

function splitNavigationSteps(steps: RouteNavigationStep[], legCount: number): RouteNavigationStep[][] {
  const result = Array.from({ length: legCount }, () => [] as RouteNavigationStep[]);
  let legIndex = 0;
  for (const step of steps) {
    result[Math.min(legIndex, legCount - 1)]?.push(step);
    if (step.maneuver.type === "arrive" && legIndex < legCount - 1) legIndex += 1;
  }
  return result;
}

export function buildRouteLegs(options: {
  route: RouteCoordinate[];
  start: RouteLegWaypoint;
  stops: RouteLegWaypoint[];
  distanceMeters: number;
  durationSeconds: number;
  navigationSteps?: RouteNavigationStep[];
}): RouteLeg[] {
  if (!options.stops.length || options.route.length < 2) return [];
  const waypoints = [options.start, ...options.stops];
  const split = splitRouteIntoLegCoordinates(
    options.route,
    waypoints.map((waypoint) => [waypoint.coordinates.lon, waypoint.coordinates.lat]),
  );
  const lengths = split.map(geometryLength);
  const totalLength = lengths.reduce((total, length) => total + length, 0) || 1;
  const stepGroups = splitNavigationSteps(options.navigationSteps ?? [], split.length);
  return split.flatMap((coordinates, index) => {
    const from = waypoints[index];
    const to = waypoints[index + 1];
    if (!from || !to) return [];
    const stepDistance = stepGroups[index].reduce((total, step) => total + step.distanceMeters, 0);
    const stepDuration = stepGroups[index].reduce((total, step) => total + step.durationSeconds, 0);
    const ratio = lengths[index] / totalLength;
    return [{
      id: `leg:${index + 1}:${from.id}:${to.id}`,
      fromStopId: from.id,
      toStopId: to.id,
      geometry: { type: "LineString" as const, coordinates },
      distanceMeters: stepDistance || options.distanceMeters * ratio,
      durationSeconds: stepDuration || options.durationSeconds * ratio,
      ...(stepGroups[index].length ? { navigationSteps: stepGroups[index] } : {}),
    }];
  });
}

export function findRouteLegForStop(legs: RouteLeg[], stopId: string | null): RouteLeg | null {
  return stopId ? legs.find((leg) => leg.toStopId === stopId) ?? null : null;
}
