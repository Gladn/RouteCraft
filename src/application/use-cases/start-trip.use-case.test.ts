import { describe, expect, it } from "vitest";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import { startTripFromPlan } from "./start-trip.use-case";

describe("startTripFromPlan", () => {
  it("преобразует возврат round-trip в отдельную финальную цель", () => {
    const result = {
      currentOrder: [0, 1, 2, 0],
      current: null,
      optimized: {
        orderedPointIndexes: [0, 2, 1, 0],
        durationSeconds: 100,
        distanceMeters: 200,
        optimizationMode: "balanced",
        algorithm: "road-matrix-multistart-2opt",
        optimalityStatus: "approximate",
        calculationTimeMs: 10,
      },
      currentGeometry: null,
      optimizedGeometry: { coordinates: [], durationSeconds: 100, distanceMeters: 200 },
      pointCount: 2,
    } satisfies RoutePlanningResult;
    const trip = startTripFromPlan({
      tripId: "round",
      routeMode: "round-trip",
      optimizationMode: "balanced",
      points: [
        { id: "s", displayName: "Старт", coordinates: { lat: 1, lon: 1 } },
        { id: "a", displayName: "Склад", originalAddress: "улица Абая, 25", coordinates: { lat: 2, lon: 2 } },
        { id: "b", displayName: "B", coordinates: { lat: 3, lon: 3 } },
      ],
      result,
      startedAt: "2026-07-13T12:00:00.000Z",
    });
    expect(trip.stops.at(-1)).toMatchObject({ kind: "return-to-start", lockedAsFinal: true });
    expect(trip.stops.find((stop) => stop.routePointId === "a")).toMatchObject({
      displayName: "Склад",
      originalAddress: "улица Абая, 25",
    });
  });
});
