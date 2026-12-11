import { haversineDistanceMeters } from "@/domain/route/optimization/fast/haversine";
import type { GeoPoint } from "@/domain/route/route.types";
import type {
  ActiveTrip,
  DriverPosition,
  NewTripStopInput,
  RemainingRoutePlan,
  StartTripInput,
  TripProgress,
  TripStop,
} from "./types";
import { buildRouteLegs, findRouteLegForStop, type RouteLeg } from "./route-legs";
import type { RouteCameraMode } from "./types";
import { routeRevisionFromGeometry } from "@/domain/offline-map/route-revision";

export const ARRIVAL_SUGGESTION_RADIUS_METERS = 100;

const nowIso = () => new Date().toISOString();
const activeStatuses = new Set(["current", "pending"]);

function sortBySequence(stops: TripStop[]): TripStop[] {
  return [...stops].sort((left, right) => left.currentSequence - right.currentSequence);
}

function promoteFirstRemaining(stops: TripStop[]): { stops: TripStop[]; currentStopId: string | null } {
  const ordered = sortBySequence(stops);
  const next = ordered.find((stop) => activeStatuses.has(stop.status));
  return {
    currentStopId: next?.id ?? null,
    stops: ordered.map((stop) => {
      if (!activeStatuses.has(stop.status)) return stop;
      return { ...stop, status: stop.id === next?.id ? "current" : "pending" };
    }),
  };
}

export function startTrip(input: StartTripInput): ActiveTrip {
  if (!input.orderedStops.length) throw new Error("Нельзя начать поездку без остановок.");
  const startedAt = input.startedAt ?? nowIso();
  const stops: TripStop[] = input.orderedStops.map((stop, index) => ({
    id: `${input.id}:stop:${index + 1}`,
    routePointId: stop.routePointId,
    originalSequence: index + 1,
    currentSequence: index + 1,
    displayName: stop.displayName,
    originalAddress: stop.originalAddress ?? stop.displayName,
    coordinates: stop.coordinates,
    status: index === 0 ? "current" : "pending",
    kind: stop.kind ?? "destination",
    lockedAsFinal: stop.lockedAsFinal ?? false,
    completedAt: null,
    skippedAt: null,
    metadata: stop.metadata,
    priority: stop.priority ?? "normal",
    orderConstraint: stop.orderConstraint ?? "none",
    fixedPosition: stop.fixedPosition,
    timeWindow: stop.timeWindow,
    serviceDurationMinutes: stop.serviceDurationMinutes,
    estimatedArrivalAt: stop.estimatedArrivalAt,
  }));
  const routeLegs = buildRouteLegs({
    route: input.routeGeometry,
    start: { id: input.source.routePointId, coordinates: input.source.coordinates },
    stops: stops.map((stop) => ({ id: stop.id, coordinates: stop.coordinates })),
    distanceMeters: input.routeDistanceMeters,
    durationSeconds: input.routeDurationSeconds,
    navigationSteps: input.routeNavigationSteps,
  });

  return {
    id: input.id,
    revision: 1,
    status: "in-progress",
    routeMode: input.routeMode,
    optimizationMode: input.optimizationMode,
    objective: input.objective ?? "balanced",
    plannedStartAt: input.plannedStartAt,
    precedence: input.precedence ?? [],
    source: input.source,
    startedAt,
    completedAt: null,
    cancelledAt: null,
    updatedAt: startedAt,
    currentStopId: stops[0].id,
    stops,
    originalRouteDurationSeconds: input.routeDurationSeconds,
    originalRouteDistanceMeters: input.routeDistanceMeters,
    remainingRouteDurationSeconds: input.routeDurationSeconds,
    remainingRouteDistanceMeters: input.routeDistanceMeters,
    remainingGeometry: input.routeGeometry,
    remainingNavigationSteps: input.routeNavigationSteps,
    routeGeometry: input.routeGeometry,
    routeLegs,
    activeLegId: routeLegs[0]?.id ?? null,
    routeMapRevision: input.routeMapRevision ?? "route-0",
    cameraMode: "follow-gps",
    selectedStopId: null,
    rebuildCount: 0,
  };
}

function transitionCurrentStop(
  trip: ActiveTrip,
  targetStatus: "completed" | "skipped",
  occurredAt = nowIso(),
): ActiveTrip {
  if (trip.status !== "in-progress" || !trip.currentStopId) return trip;
  const current = trip.stops.find((stop) => stop.id === trip.currentStopId);
  if (!current || current.status !== "current") return trip;

  const transitioned = trip.stops.map((stop) => stop.id === current.id
    ? {
        ...stop,
        status: targetStatus,
        processedAtSequence: current.currentSequence,
        processedBeforeFixedStopIds: trip.stops.filter((candidate) => (
          activeStatuses.has(candidate.status) &&
          candidate.orderConstraint === "fixed-position" &&
          current.currentSequence < candidate.currentSequence
        )).map((candidate) => candidate.id),
        completedAt: targetStatus === "completed" ? occurredAt : null,
        skippedAt: targetStatus === "skipped" ? occurredAt : null,
      }
    : activeStatuses.has(stop.status) ? { ...stop, estimatedArrivalAt: undefined } : stop);
  const promoted = promoteFirstRemaining(transitioned);
  const activeLeg = findRouteLegForStop(trip.routeLegs ?? [], promoted.currentStopId);
  const activeLegIndex = activeLeg ? (trip.routeLegs ?? []).findIndex((leg) => leg.id === activeLeg.id) : -1;
  const remainingLegs = activeLegIndex >= 0 ? (trip.routeLegs ?? []).slice(activeLegIndex) : [];
  const remainingGeometry = remainingLegs.flatMap((leg, index) => index ? leg.geometry.coordinates.slice(1) : leg.geometry.coordinates);
  return {
    ...trip,
    ...promoted,
    activeLegId: activeLeg?.id ?? null,
    selectedStopId: null,
    ...(remainingLegs.length ? {
      remainingGeometry,
      remainingRouteDistanceMeters: remainingLegs.reduce((total, leg) => total + leg.distanceMeters, 0),
      remainingRouteDurationSeconds: remainingLegs.reduce((total, leg) => total + leg.durationSeconds, 0),
      remainingNavigationSteps: remainingLegs.flatMap((leg) => leg.navigationSteps ?? []),
    } : {}),
    updatedAt: occurredAt,
    lastAction: { type: targetStatus, stopId: current.id, previousStatus: "current", occurredAt },
  };
}

export function completeCurrentStop(trip: ActiveTrip, occurredAt?: string): ActiveTrip {
  return transitionCurrentStop(trip, "completed", occurredAt);
}

export function skipCurrentStop(trip: ActiveTrip, occurredAt?: string): ActiveTrip {
  return transitionCurrentStop(trip, "skipped", occurredAt);
}

export function skipPendingStop(trip: ActiveTrip, stopId: string, occurredAt = nowIso()): ActiveTrip {
  const target = trip.stops.find((stop) => stop.id === stopId);
  if (trip.status !== "in-progress" || target?.status !== "pending") return trip;
  return {
    ...trip,
    stops: trip.stops.map((stop) => stop.id === stopId
      ? {
          ...stop,
          status: "skipped",
          skippedAt: occurredAt,
          processedAtSequence: target.currentSequence,
          processedBeforeFixedStopIds: trip.stops.filter((candidate) => (
            activeStatuses.has(candidate.status) &&
            candidate.orderConstraint === "fixed-position" &&
            target.currentSequence < candidate.currentSequence
          )).map((candidate) => candidate.id),
        }
      : activeStatuses.has(stop.status) ? { ...stop, estimatedArrivalAt: undefined } : stop),
    updatedAt: occurredAt,
    lastAction: { type: "skipped", stopId, previousStatus: "pending", occurredAt },
  };
}

export function undoLastStopAction(trip: ActiveTrip, occurredAt = nowIso()): ActiveTrip {
  if (!trip.lastAction || trip.status !== "in-progress") return trip;
  const target = trip.stops.find((stop) => stop.id === trip.lastAction?.stopId);
  if (!target || (target.status !== "completed" && target.status !== "skipped")) return trip;
  const wasCurrent = trip.lastAction.previousStatus === "current";
  const restored = trip.stops.map((stop) => {
    if (stop.id === target.id) {
      return {
        ...stop,
        status: wasCurrent ? "current" as const : "pending" as const,
        completedAt: null,
        skippedAt: null,
        processedAtSequence: undefined,
        processedBeforeFixedStopIds: undefined,
      };
    }
    return wasCurrent && stop.status === "current" ? { ...stop, status: "pending" as const } : stop;
  });
  const restoredCurrentStopId = wasCurrent ? target.id : trip.currentStopId;
  const restoredLeg = findRouteLegForStop(trip.routeLegs ?? [], restoredCurrentStopId);
  const restoredLegIndex = restoredLeg ? (trip.routeLegs ?? []).findIndex((leg) => leg.id === restoredLeg.id) : -1;
  const remainingLegs = restoredLegIndex >= 0 ? (trip.routeLegs ?? []).slice(restoredLegIndex) : [];
  return {
    ...trip,
    stops: sortBySequence(restored),
    currentStopId: restoredCurrentStopId,
    activeLegId: restoredLeg?.id ?? trip.activeLegId,
    ...(remainingLegs.length ? {
      remainingGeometry: remainingLegs.flatMap((leg, index) => index ? leg.geometry.coordinates.slice(1) : leg.geometry.coordinates),
      remainingRouteDistanceMeters: remainingLegs.reduce((total, leg) => total + leg.distanceMeters, 0),
      remainingRouteDurationSeconds: remainingLegs.reduce((total, leg) => total + leg.durationSeconds, 0),
      remainingNavigationSteps: remainingLegs.flatMap((leg) => leg.navigationSteps ?? []),
    } : {}),
    updatedAt: occurredAt,
    lastAction: undefined,
  };
}

export function getRemainingStops(trip: ActiveTrip): TripStop[] {
  return sortBySequence(trip.stops.filter((stop) => activeStatuses.has(stop.status)));
}

export function getCurrentStop(trip: ActiveTrip): TripStop | null {
  return trip.stops.find((stop) => stop.id === trip.currentStopId && stop.status === "current") ?? null;
}

export function getTripRouteLegs(trip: ActiveTrip): RouteLeg[] {
  if (trip.routeLegs?.length) return trip.routeLegs;
  const remaining = getRemainingStops(trip);
  return buildRouteLegs({
    route: trip.remainingGeometry,
    start: { id: "legacy-route-start", coordinates: getRerouteStart(trip) },
    stops: remaining.map((stop) => ({ id: stop.id, coordinates: stop.coordinates })),
    distanceMeters: trip.remainingRouteDistanceMeters,
    durationSeconds: trip.remainingRouteDurationSeconds,
    navigationSteps: trip.remainingNavigationSteps,
  });
}

export function getActiveRouteLeg(trip: ActiveTrip): RouteLeg | null {
  const legs = getTripRouteLegs(trip);
  return legs.find((leg) => leg.id === trip.activeLegId)
    ?? findRouteLegForStop(legs, trip.currentStopId);
}

export function getRouteLegToStop(trip: ActiveTrip, stopId: string): RouteLeg | null {
  return findRouteLegForStop(getTripRouteLegs(trip), stopId);
}

export function getTripProgress(trip: ActiveTrip): TripProgress {
  const completed = trip.stops.filter((stop) => stop.status === "completed").length;
  const skipped = trip.stops.filter((stop) => stop.status === "skipped").length;
  return {
    total: trip.stops.length,
    completed,
    skipped,
    remaining: trip.stops.length - completed - skipped,
  };
}

export function getRerouteStart(trip: ActiveTrip): GeoPoint {
  if (trip.currentLocation) return { lat: trip.currentLocation.lat, lon: trip.currentLocation.lon };
  const latestCompleted = [...trip.stops]
    .filter((stop) => stop.status === "completed" && stop.completedAt)
    .sort((left, right) => (right.completedAt ?? "").localeCompare(left.completedAt ?? ""))[0];
  return latestCompleted?.coordinates ?? trip.source.coordinates;
}

export function buildRemainingRoutePlan(trip: ActiveTrip): RemainingRoutePlan {
  const remaining = getRemainingStops(trip);
  const terminal = [...remaining].reverse().find((stop) => stop.lockedAsFinal);
  const ordered = terminal
    ? [...remaining.filter((stop) => stop.id !== terminal.id), terminal]
    : remaining;
  return {
    start: getRerouteStart(trip),
    stops: ordered,
    routeMode: terminal ? "fixed-finish" : "free-finish",
    optimizationMode: trip.optimizationMode === "max" ? "balanced" : trip.optimizationMode,
    objective: trip.objective ?? "balanced",
    plannedStartAt: new Date().toISOString(),
    precedence: (trip.precedence ?? []).filter((rule) => (
      ordered.some((stop) => stop.routePointId === rule.beforeStopId)
      && ordered.some((stop) => stop.routePointId === rule.afterStopId)
    )),
  };
}

export function applyRemainingRoute(
  trip: ActiveTrip,
  orderedStopIds: string[],
  geometry: [number, number][],
  durationSeconds: number,
  distanceMeters: number,
  navigationSteps?: ActiveTrip["remainingNavigationSteps"],
  estimatedArrivalsByStopId?: Record<string, string | undefined>,
  occurredAt = nowIso(),
): ActiveTrip {
  const remainingById = new Map(getRemainingStops(trip).map((stop) => [stop.id, stop]));
  const orderedRemaining = orderedStopIds.flatMap((id) => {
    const stop = remainingById.get(id);
    return stop ? [stop] : [];
  });
  if (orderedRemaining.length !== remainingById.size) return trip;
  const processed = sortBySequence(trip.stops.filter((stop) => !activeStatuses.has(stop.status)));
  const firstRemainingId = orderedRemaining[0]?.id ?? null;
  const stops = [...processed, ...orderedRemaining].map((stop, index) => ({
    ...stop,
    currentSequence: index + 1,
    status: activeStatuses.has(stop.status)
      ? (stop.id === firstRemainingId ? "current" as const : "pending" as const)
      : stop.status,
    estimatedArrivalAt: activeStatuses.has(stop.status)
      ? estimatedArrivalsByStopId?.[stop.id]
      : stop.estimatedArrivalAt,
  }));
  const routeLegs = buildRouteLegs({
    route: geometry,
    start: { id: "current-route-start", coordinates: getRerouteStart(trip) },
    stops: orderedRemaining.map((stop) => ({ id: stop.id, coordinates: stop.coordinates })),
    distanceMeters,
    durationSeconds,
    navigationSteps,
  });
  return {
    ...trip,
    stops,
    currentStopId: firstRemainingId,
    remainingGeometry: geometry,
    remainingRouteDurationSeconds: durationSeconds,
    remainingRouteDistanceMeters: distanceMeters,
    remainingNavigationSteps: navigationSteps,
    routeLegs,
    activeLegId: routeLegs[0]?.id ?? null,
    routeGeometry: geometry,
    routeMapRevision: routeRevisionFromGeometry(geometry),
    selectedStopId: null,
    navigationState: undefined,
    rebuildCount: trip.rebuildCount + 1,
    updatedAt: occurredAt,
    lastAction: undefined,
  };
}

export function applyRemainingGeometry(
  trip: ActiveTrip,
  geometry: [number, number][],
  durationSeconds: number,
  distanceMeters: number,
  navigationSteps?: ActiveTrip["remainingNavigationSteps"],
  occurredAt = nowIso(),
): ActiveTrip {
  const remaining = getRemainingStops(trip);
  const routeLegs = buildRouteLegs({
    route: geometry,
    start: { id: "current-route-start", coordinates: getRerouteStart(trip) },
    stops: remaining.map((stop) => ({ id: stop.id, coordinates: stop.coordinates })),
    distanceMeters,
    durationSeconds,
    navigationSteps,
  });
  return {
    ...trip,
    stops: trip.stops.map((stop) => activeStatuses.has(stop.status)
      ? { ...stop, estimatedArrivalAt: undefined }
      : stop),
    remainingGeometry: geometry,
    remainingRouteDurationSeconds: durationSeconds,
    remainingRouteDistanceMeters: distanceMeters,
    remainingNavigationSteps: navigationSteps,
    routeLegs,
    activeLegId: routeLegs[0]?.id ?? null,
    routeGeometry: geometry,
    routeMapRevision: routeRevisionFromGeometry(geometry),
    selectedStopId: null,
    navigationState: undefined,
    rebuildCount: trip.rebuildCount + 1,
    updatedAt: occurredAt,
  };
}

export function addTripStop(
  trip: ActiveTrip,
  input: NewTripStopInput,
  occurredAt = nowIso(),
): ActiveTrip {
  if (trip.status !== "in-progress") return trip;
  const ordered = sortBySequence(trip.stops);
  const insertIndex = ordered.findIndex((stop) => stop.lockedAsFinal && activeStatuses.has(stop.status));
  const stop: TripStop = {
    id: input.id,
    routePointId: input.routePointId,
    originalSequence: trip.stops.length + 1,
    currentSequence: 0,
    displayName: input.displayName,
    originalAddress: input.originalAddress ?? input.displayName,
    coordinates: input.coordinates,
    status: trip.currentStopId ? "pending" : "current",
    kind: "destination",
    lockedAsFinal: false,
    completedAt: null,
    skippedAt: null,
    priority: "normal",
    orderConstraint: "none",
  };
  ordered.splice(insertIndex < 0 ? ordered.length : insertIndex, 0, stop);
  const stops = ordered.map((item, index) => ({ ...item, currentSequence: index + 1 }));
  return {
    ...trip,
    stops,
    currentStopId: trip.currentStopId ?? stop.id,
    updatedAt: occurredAt,
    lastAction: undefined,
  };
}

export function updatePendingTripStop(
  trip: ActiveTrip,
  stopId: string,
  update: Pick<NewTripStopInput, "displayName" | "originalAddress" | "coordinates">,
  occurredAt = nowIso(),
): ActiveTrip {
  const target = trip.stops.find((stop) => stop.id === stopId);
  if (trip.status !== "in-progress" || target?.status !== "pending") return trip;
  return {
    ...trip,
    stops: trip.stops.map((stop) => stop.id === stopId ? { ...stop, ...update } : stop),
    updatedAt: occurredAt,
    lastAction: undefined,
  };
}

export function removePendingTripStop(
  trip: ActiveTrip,
  stopId: string,
  occurredAt = nowIso(),
): ActiveTrip {
  const target = trip.stops.find((stop) => stop.id === stopId);
  if (trip.status !== "in-progress" || target?.status !== "pending" || target.lockedAsFinal) return trip;
  const stops = sortBySequence(trip.stops.filter((stop) => stop.id !== stopId))
    .map((stop, index) => ({
      ...stop,
      currentSequence: index + 1,
      fixedPosition:
        stop.orderConstraint === "fixed-position" &&
        stop.fixedPosition !== undefined &&
        target.currentSequence < stop.currentSequence
          ? Math.max(1, stop.fixedPosition - 1)
          : stop.fixedPosition,
    }));
  return { ...trip, stops, updatedAt: occurredAt, lastAction: undefined };
}

export function updateTripLocation(trip: ActiveTrip, position: DriverPosition): ActiveTrip {
  if (trip.status !== "in-progress") return trip;
  return { ...trip, currentLocation: position };
}

export function updateTripNavigationState(
  trip: ActiveTrip,
  state: ActiveTrip["navigationState"],
): ActiveTrip {
  if (trip.status !== "in-progress") return trip;
  return { ...trip, navigationState: state };
}

export function updateTripCameraState(
  trip: ActiveTrip,
  cameraMode: RouteCameraMode,
  selectedStopId: string | null = cameraMode === "stop-detail" ? trip.selectedStopId ?? null : null,
  occurredAt = nowIso(),
): ActiveTrip {
  if (trip.status !== "in-progress") return trip;
  if (trip.cameraMode === cameraMode && (trip.selectedStopId ?? null) === selectedStopId) return trip;
  return { ...trip, cameraMode, selectedStopId, updatedAt: occurredAt };
}

export function distanceToCurrentStop(
  trip: ActiveTrip,
  position: DriverPosition | null = trip.currentLocation ?? null,
): number | null {
  const current = getCurrentStop(trip);
  if (!current || !position) return null;
  return haversineDistanceMeters(position, current.coordinates);
}

export function shouldSuggestArrival(
  trip: ActiveTrip,
  radiusMeters = ARRIVAL_SUGGESTION_RADIUS_METERS,
  position: DriverPosition | null = trip.currentLocation ?? null,
): boolean {
  if (!position || (position.accuracyMeters ?? 0) > Math.max(radiusMeters, 150)) return false;
  const distance = distanceToCurrentStop(trip, position);
  const accuracyAllowance = Math.min(position.accuracyMeters ?? 0, 25);
  return distance !== null && distance <= radiusMeters + accuracyAllowance;
}

export function finishTrip(trip: ActiveTrip, occurredAt = nowIso()): ActiveTrip {
  if (trip.status !== "in-progress") return trip;
  return {
    ...trip,
    status: "completed",
    completedAt: occurredAt,
    currentStopId: null,
    updatedAt: occurredAt,
    lastAction: undefined,
  };
}

export function cancelTrip(trip: ActiveTrip, occurredAt = nowIso()): ActiveTrip {
  if (trip.status !== "in-progress") return trip;
  return {
    ...trip,
    status: "cancelled",
    cancelledAt: occurredAt,
    currentStopId: null,
    updatedAt: occurredAt,
    lastAction: undefined,
  };
}
