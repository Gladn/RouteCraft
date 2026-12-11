import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { startTrip, completeCurrentStop, skipCurrentStop, updateTripLocation } from "@/domain/trip/trip-state";
import { RouteCraftDatabase } from "./indexed-db/routecraft-database";
import { IndexedDbTripRepository, TripRevisionConflictError } from "./indexed-db-trip.repository";

function trip() {
  return startTrip({
    id: "idb-trip",
    routeMode: "free-finish",
    optimizationMode: "balanced",
    objective: "fastest",
    plannedStartAt: "2026-07-15T09:00:00.000Z",
    precedence: [{ beforeStopId: "a", afterStopId: "b" }],
    source: { routePointId: "s", displayName: "Старт", coordinates: { lat: 43.2, lon: 76.9 } },
    orderedStops: [
      { routePointId: "a", displayName: "Клиент A", originalAddress: "улица Абая, 25", coordinates: { lat: 43.21, lon: 76.91 }, priority: "high", timeWindow: { start: "09:00", end: "10:00" } },
      { routePointId: "b", displayName: "B", coordinates: { lat: 43.22, lon: 76.92 }, orderConstraint: "fixed-position", fixedPosition: 2 },
    ],
    routeDurationSeconds: 600,
    routeDistanceMeters: 5_000,
    routeGeometry: [[76.9, 43.2], [76.92, 43.22]],
    routeNavigationSteps: [{
      id: "lane-step",
      distanceMeters: 100,
      durationSeconds: 20,
      name: "Абая",
      maneuver: { type: "turn", location: [76.91, 43.21] },
      lanes: [
        { indications: ["straight"], validity: "invalid", isValid: false },
        { indications: ["right"], validity: "valid", isValid: true, isActive: true },
      ],
    }],
    startedAt: "2026-07-15T09:00:00.000Z",
  });
}

describe("IndexedDbTripRepository", () => {
  it("restores a complete snapshot including constraints and GPS", async () => {
    const repository = new IndexedDbTripRepository(new RouteCraftDatabase(new IDBFactory()));
    const value = updateTripLocation(trip(), { lat: 43.205, lon: 76.905, recordedAt: "2026-07-15T09:05:00.000Z" });
    await repository.saveTrip(value);
    const restored = await repository.getActiveTrip();
    expect(restored).toMatchObject({ id: "idb-trip", objective: "fastest", precedence: [{ beforeStopId: "a", afterStopId: "b" }], currentLocation: { lat: 43.205 } });
    expect(restored?.stops[0]).toMatchObject({ displayName: "Клиент A", originalAddress: "улица Абая, 25", priority: "high", timeWindow: { start: "09:00", end: "10:00" } });
    expect(restored?.stops[1]).toMatchObject({ orderConstraint: "fixed-position", fixedPosition: 2 });
    expect(restored?.remainingNavigationSteps?.[0].lanes).toEqual([
      { indications: ["straight"], validity: "invalid", isValid: false },
      { indications: ["right"], validity: "valid", isValid: true, isActive: true },
    ]);
  });

  it("persists visited and skipped progress", async () => {
    const repository = new IndexedDbTripRepository(new RouteCraftDatabase(new IDBFactory()));
    let value = completeCurrentStop(trip(), "2026-07-15T09:10:00.000Z");
    value = skipCurrentStop(value, "2026-07-15T09:15:00.000Z");
    await repository.saveTrip(value);
    const restored = await repository.getActiveTrip();
    expect(restored?.stops.map((stop) => stop.status)).toEqual(["completed", "skipped"]);
  });

  it("evicts noncritical data and retries active trip after quota exhaustion", async () => {
    let attempts = 0;
    const cleared: string[] = [];
    const database = {
      update: async () => {
        attempts += 1;
        if (attempts === 1) throw new DOMException("Storage full", "QuotaExceededError");
      },
      clear: async (store: string) => { cleared.push(store); },
    };
    const repository = new IndexedDbTripRepository(database as never);
    await repository.saveTrip(trip());
    expect(attempts).toBe(2);
    expect(cleared).toEqual(["routeHistory", "appMetadata"]);
  });

  it("rejects a stale revision instead of overwriting a newer tab", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    const first = new IndexedDbTripRepository(database);
    const second = new IndexedDbTripRepository(database);
    const base = trip();
    await first.saveTrip(base);
    const completed = { ...completeCurrentStop(base, "2026-07-15T09:10:00.000Z"), revision: 2 };
    const skipped = { ...skipCurrentStop(base, "2026-07-15T09:11:00.000Z"), revision: 2 };
    await first.saveTrip(completed);
    await expect(second.saveTrip(skipped)).rejects.toBeInstanceOf(TripRevisionConflictError);
    expect((await first.getActiveTrip())?.stops[0].status).toBe("completed");
  });
});
