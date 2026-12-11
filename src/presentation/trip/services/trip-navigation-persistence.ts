import { updateTripNavigationState } from "@/domain/trip/trip-state";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import type { ActiveTrip } from "@/domain/trip/types";

export function applyNavigationTrackingState(
  trip: ActiveTrip,
  tracking: Pick<RouteTrackingState, "isOffRoute" | "distanceFromRouteMeters">,
  occurredAt = new Date().toISOString(),
): { trip: ActiveTrip; shouldPersist: boolean; transition: "off-route" | "on-route" | null } {
  const previous = trip.navigationState?.isOffRoute ?? false;
  const transition = previous === tracking.isOffRoute
    ? null
    : tracking.isOffRoute ? "off-route" : "on-route";
  return {
    trip: updateTripNavigationState(trip, {
      isOffRoute: tracking.isOffRoute,
      distanceFromRouteMeters: tracking.distanceFromRouteMeters,
      detectedAt: tracking.isOffRoute
        ? trip.navigationState?.detectedAt ?? occurredAt
        : null,
    }),
    shouldPersist: transition !== null,
    transition,
  };
}
