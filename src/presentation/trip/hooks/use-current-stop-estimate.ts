"use client";

import { useEffect, useRef, useState } from "react";
import type { RouteGeometryResult } from "@/domain/route/route.types";
import { haversineDistanceMeters } from "@/domain/route/optimization/fast/haversine";
import type { DriverPosition, TripStop } from "@/domain/trip/types";
import { requestRouteGeometry } from "@/presentation/route-planner/services/route-planner-api";

const ESTIMATE_REFRESH_DISTANCE_METERS = 500;
const ESTIMATE_REFRESH_INTERVAL_MS = 120_000;

type EstimateState = {
  stopId: string;
  result: RouteGeometryResult;
};

export function useCurrentStopEstimate(
  location: DriverPosition | undefined,
  stop: TripStop | null,
): RouteGeometryResult | null {
  const [estimate, setEstimate] = useState<EstimateState | null>(null);
  const requestSequence = useRef(0);
  const lastRequest = useRef<{
    stopId: string;
    position: { lat: number; lon: number };
    requestedAt: number;
  } | null>(null);

  useEffect(() => {
    if (!location || !stop) return;
    const previous = lastRequest.current;
    const movedEnough = !previous
      || previous.stopId !== stop.id
      || haversineDistanceMeters(previous.position, location) >= ESTIMATE_REFRESH_DISTANCE_METERS;
    const oldEnough = !previous || Date.now() - previous.requestedAt >= ESTIMATE_REFRESH_INTERVAL_MS;
    if (!movedEnough && !oldEnough) return;

    lastRequest.current = {
      stopId: stop.id,
      position: { lat: location.lat, lon: location.lon },
      requestedAt: Date.now(),
    };
    const sequence = ++requestSequence.current;
    void requestRouteGeometry([
      { lat: location.lat, lon: location.lon },
      stop.coordinates,
    ]).then((result) => {
      if (sequence === requestSequence.current) setEstimate({ stopId: stop.id, result });
    }).catch(() => {
      // Haversine distance remains available when road ETA cannot be refreshed.
    });
  }, [location, stop]);

  return estimate && estimate.stopId === stop?.id ? estimate.result : null;
}
