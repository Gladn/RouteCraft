import {
  applyRemainingGeometry,
  applyRemainingRoute,
  buildRemainingRoutePlan,
  getRemainingStops,
  getRerouteStart,
} from "@/domain/trip/trip-state";
import type { ActiveTrip } from "@/domain/trip/types";
import type { RouteStopOptions } from "@/domain/route/stop.types";
import {
  requestOptimizedRoute,
  requestRouteGeometry,
} from "@/presentation/route-planner/services/route-planner-api";

export type TripRerouteResult = {
  trip: ActiveTrip;
  savedSeconds: number;
  changed: boolean;
};

export function buildRemainingStopOptions(baseTrip: ActiveTrip, stops: ActiveTrip["stops"]): RouteStopOptions[] {
  return stops.map((stop, index) => {
    const processedDestinationsBeforeTarget = baseTrip.stops.filter((processed) => (
      (processed.status === "completed" || processed.status === "skipped") &&
      processed.kind === "destination" &&
      (processed.processedBeforeFixedStopIds
        ? processed.processedBeforeFixedStopIds.includes(stop.id)
        : (processed.processedAtSequence ?? processed.currentSequence) < stop.currentSequence)
    )).length;
    const shiftedPosition = stop.fixedPosition === undefined
      ? undefined
      : stop.fixedPosition - processedDestinationsBeforeTarget;
    const applicableFixedPosition = shiftedPosition && shiftedPosition >= 1 && shiftedPosition <= stops.length
      ? shiftedPosition
      : undefined;
    return {
      id: stop.routePointId,
      pointIndex: index + 1,
      metadata: stop.metadata,
      priority: stop.priority ?? "normal",
      orderConstraint: stop.orderConstraint === "fixed-position" && !applicableFixedPosition
        ? "none"
        : stop.orderConstraint ?? "none",
      fixedPosition: applicableFixedPosition,
      timeWindow: stop.timeWindow,
      serviceDurationMinutes: stop.serviceDurationMinutes ?? 0,
    };
  });
}

export async function rerouteRemainingTrip(
  baseTrip: ActiveTrip,
  signal?: AbortSignal,
): Promise<TripRerouteResult> {
  const plan = buildRemainingRoutePlan(baseTrip);
  if (!plan.stops.length) return { trip: baseTrip, savedSeconds: 0, changed: false };

  if (plan.stops.length === 1) {
    const geometry = await requestRouteGeometry([plan.start, plan.stops[0].coordinates], { signal });
    const estimatedArrivalAt = new Date(Date.now() + geometry.durationSeconds * 1000).toISOString();
    return {
      trip: applyRemainingRoute(
        baseTrip,
        [plan.stops[0].id],
        geometry.coordinates,
        geometry.durationSeconds,
        geometry.distanceMeters,
        geometry.navigationSteps,
        { [plan.stops[0].id]: estimatedArrivalAt },
      ),
      savedSeconds: 0,
      changed: true,
    };
  }

  const result = await requestOptimizedRoute(
    plan.start,
    plan.stops.map((stop) => stop.coordinates),
    plan.routeMode,
    plan.optimizationMode,
    plan.objective,
    buildRemainingStopOptions(baseTrip, plan.stops),
    plan.precedence,
    plan.plannedStartAt,
    { signal },
  );
  const orderedStopIds = result.optimized.orderedPointIndexes
    .filter((pointIndex) => pointIndex !== 0)
    .map((pointIndex) => plan.stops[pointIndex - 1]?.id)
    .filter((id): id is string => Boolean(id));
  const schedule = result.variants
    ?.find((variant) => variant.id === result.activeVariantId)
    ?.schedule;
  const estimatedArrivalsByStopId = Object.fromEntries(
    (schedule?.items ?? []).flatMap((item) => {
      const stop = plan.stops[item.pointIndex - 1];
      return stop ? [[stop.id, item.arrivalAt] as const] : [];
    }),
  );

  return {
    trip: applyRemainingRoute(
      baseTrip,
      orderedStopIds,
      result.optimizedGeometry.coordinates,
      result.optimized.durationSeconds,
      result.optimized.distanceMeters,
      result.optimizedGeometry.navigationSteps,
      estimatedArrivalsByStopId,
    ),
    savedSeconds: result.current
      ? Math.max(0, result.current.durationSeconds - result.optimized.durationSeconds)
      : 0,
    changed: true,
  };
}

export async function refreshRemainingTripGeometry(
  baseTrip: ActiveTrip,
  signal?: AbortSignal,
): Promise<ActiveTrip> {
  const remaining = getRemainingStops(baseTrip);
  if (!remaining.length) return applyRemainingGeometry(baseTrip, [], 0, 0, []);
  const geometry = await requestRouteGeometry([
    getRerouteStart(baseTrip),
    ...remaining.map((stop) => stop.coordinates),
  ], { signal });
  return applyRemainingGeometry(
    baseTrip,
    geometry.coordinates,
    geometry.durationSeconds,
    geometry.distanceMeters,
    geometry.navigationSteps,
  );
}
