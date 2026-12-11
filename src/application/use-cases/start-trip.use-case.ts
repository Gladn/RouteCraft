import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { OptimizationMode, RouteObjective } from "@/domain/route/optimization/types";
import type { RouteMode } from "@/domain/route/route.types";
import type {
  PrecedenceConstraint,
  StopMetadata,
  StopOrderConstraint,
  StopPriority,
  TimeWindow,
} from "@/domain/route/stop.types";
import { startTrip } from "@/domain/trip/trip-state";
import type { ActiveTrip, StartTripStopInput } from "@/domain/trip/types";

export type PlannedRoutePoint = {
  id: string;
  displayName: string;
  originalAddress?: string;
  coordinates: { lat: number; lon: number };
  metadata?: StopMetadata;
  priority?: StopPriority;
  orderConstraint?: StopOrderConstraint;
  fixedPosition?: number;
  timeWindow?: TimeWindow;
  serviceDurationMinutes?: number;
};

export type StartTripFromPlanRequest = {
  tripId: string;
  points: PlannedRoutePoint[];
  routeMode: RouteMode;
  optimizationMode: OptimizationMode;
  objective?: RouteObjective;
  plannedStartAt?: string;
  precedence?: PrecedenceConstraint[];
  result: RoutePlanningResult;
  startedAt?: string;
  routeMapRevision?: string;
};

export function startTripFromPlan(request: StartTripFromPlanRequest): ActiveTrip {
  const source = request.points[0];
  if (!source) throw new Error("Не найдена стартовая точка маршрута.");

  const indexes = request.result.optimized.orderedPointIndexes.slice(1);
  const orderedStops: StartTripStopInput[] = indexes.map((pointIndex, index) => {
    if (pointIndex === 0 && request.routeMode === "round-trip") {
      return {
        routePointId: source.id,
        displayName: `Возвращение: ${source.displayName}`,
        originalAddress: source.originalAddress ?? source.displayName,
        coordinates: source.coordinates,
        kind: "return-to-start",
        lockedAsFinal: true,
      };
    }
    const point = request.points[pointIndex];
    if (!point) throw new Error(`Не найдена точка маршрута №${pointIndex}.`);
    return {
      routePointId: point.id,
      displayName: point.displayName,
      originalAddress: point.originalAddress ?? point.displayName,
      coordinates: point.coordinates,
      metadata: point.metadata,
      priority: point.priority,
      orderConstraint: point.orderConstraint,
      fixedPosition: point.fixedPosition,
      timeWindow: point.timeWindow,
      serviceDurationMinutes: point.serviceDurationMinutes,
      estimatedArrivalAt: request.result.variants
        ?.find((variant) => variant.id === request.result.activeVariantId)
        ?.schedule?.items.find((item) => item.pointIndex === pointIndex)?.arrivalAt,
      lockedAsFinal: request.routeMode === "fixed-finish" && index === indexes.length - 1,
    };
  });

  return startTrip({
    id: request.tripId,
    routeMode: request.routeMode,
    optimizationMode: request.optimizationMode,
    objective: request.objective ?? request.result.objective ?? "balanced",
    plannedStartAt: request.plannedStartAt ?? request.result.plannedStartAt,
    precedence: request.precedence ?? [],
    source: {
      routePointId: source.id,
      displayName: source.displayName,
      originalAddress: source.originalAddress ?? source.displayName,
      coordinates: source.coordinates,
    },
    orderedStops,
    routeDurationSeconds: request.result.optimized.durationSeconds,
    routeDistanceMeters: request.result.optimized.distanceMeters,
    routeGeometry: request.result.optimizedGeometry.coordinates,
    routeNavigationSteps: request.result.optimizedGeometry.navigationSteps,
    routeMapRevision: request.routeMapRevision,
    startedAt: request.startedAt,
  });
}
