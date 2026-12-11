"use client";

import { useMemo, useState } from "react";
import {
  createRouteTrackingModel,
  trackRoutePosition,
  type RouteTrackingState,
} from "@/domain/trip/navigation/route-tracker";
import type { ActiveTrip } from "@/domain/trip/types";

class RouteTrackingCursor {
  private routeKey: string | null = null;
  private state: RouteTrackingState | undefined;

  track(
    key: string,
    model: NonNullable<ReturnType<typeof createRouteTrackingModel>>,
    location: NonNullable<ActiveTrip["currentLocation"]>,
  ): RouteTrackingState {
    const previous = this.routeKey === key ? this.state : undefined;
    this.routeKey = key;
    this.state = trackRoutePosition(model, location, previous);
    return this.state;
  }

  reset(): null {
    this.routeKey = null;
    this.state = undefined;
    return null;
  }
}

export function useRouteTracking(trip: ActiveTrip | null, locationIsLive = true): RouteTrackingState | null {
  const [cursor] = useState(() => new RouteTrackingCursor());
  const currentLocation = locationIsLive ? trip?.currentLocation : undefined;
  const model = useMemo(() => createRouteTrackingModel(
    trip?.remainingGeometry ?? [],
    trip?.remainingRouteDistanceMeters ?? 0,
    trip?.remainingRouteDurationSeconds ?? 0,
    trip?.remainingNavigationSteps,
  ), [
    trip?.remainingGeometry,
    trip?.remainingNavigationSteps,
    trip?.remainingRouteDistanceMeters,
    trip?.remainingRouteDurationSeconds,
  ]);

  const routeKey = `${trip?.id ?? "none"}:${trip?.rebuildCount ?? 0}`;

  return useMemo(() => {
    if (!model || !currentLocation) return cursor.reset();
    return cursor.track(routeKey, model, currentLocation);
  }, [currentLocation, cursor, model, routeKey]);
}
