import { describe, expect, it } from "vitest";
import {
  buildRemainingRoutePlan,
  applyRemainingRoute,
  completeCurrentStop,
  getRemainingStops,
  removePendingTripStop,
  skipPendingStop,
  startTrip,
} from "@/domain/trip/trip-state";
import { buildRemainingStopOptions } from "./trip-rerouting";

describe("trip rerouting constraints", () => {
  it("keeps all applicable remaining constraints and shifts fixed positions", () => {
    const started = startTrip({
      id: "reroute",
      routeMode: "fixed-finish",
      optimizationMode: "balanced",
      objective: "shortest",
      precedence: [{ beforeStopId: "b", afterStopId: "c" }],
      source: { routePointId: "s", displayName: "S", coordinates: { lat: 1, lon: 1 } },
      orderedStops: [
        { routePointId: "a", displayName: "A", coordinates: { lat: 2, lon: 2 } },
        { routePointId: "b", displayName: "B", coordinates: { lat: 3, lon: 3 }, priority: "high", timeWindow: { start: "10:00", end: "11:00" }, serviceDurationMinutes: 15 },
        { routePointId: "c", displayName: "C", coordinates: { lat: 4, lon: 4 }, orderConstraint: "fixed-position", fixedPosition: 3, lockedAsFinal: true },
      ],
      routeDurationSeconds: 100,
      routeDistanceMeters: 100,
      routeGeometry: [],
      startedAt: "2026-07-15T09:00:00.000Z",
    });
    const trip = completeCurrentStop(started, "2026-07-15T09:10:00.000Z");
    const remaining = trip.stops.filter((stop) => stop.status === "current" || stop.status === "pending");
    const options = buildRemainingStopOptions(trip, remaining);
    expect(options[0]).toMatchObject({ id: "b", pointIndex: 1, priority: "high", timeWindow: { start: "10:00", end: "11:00" }, serviceDurationMinutes: 15 });
    expect(options[1]).toMatchObject({ id: "c", pointIndex: 2, orderConstraint: "fixed-position", fixedPosition: 2 });
  });

  function routeWithFixedStop(options: { lockedAsFinal?: boolean } = {}) {
    return startTrip({
      id: "edge-cases",
      routeMode: options.lockedAsFinal ? "fixed-finish" : "free-finish",
      optimizationMode: "balanced",
      objective: "balanced",
      precedence: [
        { beforeStopId: "b", afterStopId: "d" },
        { beforeStopId: "c", afterStopId: "f" },
      ],
      source: { routePointId: "s", displayName: "S", coordinates: { lat: 1, lon: 1 } },
      orderedStops: ["a", "b", "c", "d", "e", "f"].map((id, index) => ({
        routePointId: id,
        displayName: id.toUpperCase(),
        coordinates: { lat: index + 2, lon: index + 2 },
        orderConstraint: id === (options.lockedAsFinal ? "f" : "d") ? "fixed-position" as const : "none" as const,
        fixedPosition: id === "d" ? 4 : id === "f" && options.lockedAsFinal ? 6 : undefined,
        lockedAsFinal: id === "f" && options.lockedAsFinal,
      })),
      routeDurationSeconds: 100,
      routeDistanceMeters: 100,
      routeGeometry: [],
      startedAt: "2026-07-15T09:00:00.000Z",
    });
  }

  function fixedOption(trip: ReturnType<typeof routeWithFixedStop>, id = "d") {
    return buildRemainingStopOptions(trip, getRemainingStops(trip))
      .find((option) => option.id === id);
  }

  it("shifts a fixed position after a pending stop before it is skipped", () => {
    const started = routeWithFixedStop();
    const before = started.stops.find((stop) => stop.routePointId === "b")!;
    const trip = skipPendingStop(started, before.id);
    expect(fixedOption(trip)).toMatchObject({ fixedPosition: 3, orderConstraint: "fixed-position" });
  });

  it("does not shift a fixed position when a later pending stop is skipped", () => {
    const started = routeWithFixedStop();
    const after = started.stops.find((stop) => stop.routePointId === "f")!;
    const trip = skipPendingStop(started, after.id);
    expect(fixedOption(trip)).toMatchObject({ fixedPosition: 4, orderConstraint: "fixed-position" });
  });

  it("counts only multiple processed stops that were before the fixed target", () => {
    let trip = routeWithFixedStop();
    for (const id of ["b", "e", "f"]) {
      const stop = trip.stops.find((item) => item.routePointId === id)!;
      trip = skipPendingStop(trip, stop.id);
    }
    const remainingIds = getRemainingStops(trip).map((stop) => stop.id);
    trip = applyRemainingRoute(trip, remainingIds, [], 0, 0);
    expect(fixedOption(trip)).toMatchObject({ fixedPosition: 3, orderConstraint: "fixed-position" });
  });

  it("preserves the relative fixed position when pending stops are removed", () => {
    let trip = routeWithFixedStop();
    const before = trip.stops.find((stop) => stop.routePointId === "b")!;
    trip = removePendingTripStop(trip, before.id);
    const after = trip.stops.find((stop) => stop.routePointId === "f")!;
    trip = removePendingTripStop(trip, after.id);
    expect(fixedOption(trip)).toMatchObject({ fixedPosition: 3, orderConstraint: "fixed-position" });
  });

  it("keeps precedence between remaining stops together with fixedPosition", () => {
    const started = routeWithFixedStop();
    const unrelated = started.stops.find((stop) => stop.routePointId === "c")!;
    const trip = skipPendingStop(started, unrelated.id);
    const plan = buildRemainingRoutePlan(trip);
    expect(plan.precedence).toEqual([{ beforeStopId: "b", afterStopId: "d" }]);
    expect(fixedOption(trip)).toMatchObject({ fixedPosition: 3 });
  });

  it("keeps a fixed finish last after earlier stops are processed", () => {
    const started = routeWithFixedStop({ lockedAsFinal: true });
    const before = started.stops.find((stop) => stop.routePointId === "b")!;
    const trip = skipPendingStop(started, before.id);
    const plan = buildRemainingRoutePlan(trip);
    expect(plan.routeMode).toBe("fixed-finish");
    expect(plan.stops.at(-1)?.routePointId).toBe("f");
    expect(fixedOption(trip, "f")).toMatchObject({ fixedPosition: 5, orderConstraint: "fixed-position" });
  });
});
