import { describe, expect, it } from "vitest";
import { startTrip } from "@/domain/trip/trip-state";
import { applyNavigationTrackingState } from "./trip-navigation-persistence";
import { IDBFactory } from "fake-indexeddb";
import { RouteCraftDatabase } from "@/infrastructure/persistence/indexed-db/routecraft-database";
import { IndexedDbTripRepository } from "@/infrastructure/persistence/indexed-db-trip.repository";

function trip() {
  return startTrip({
    id: "navigation", routeMode: "free-finish", optimizationMode: "balanced",
    source: { routePointId: "s", displayName: "S", coordinates: { lat: 1, lon: 1 } },
    orderedStops: [{ routePointId: "a", displayName: "A", coordinates: { lat: 2, lon: 2 } }],
    routeDurationSeconds: 10, routeDistanceMeters: 10, routeGeometry: [[1, 1], [2, 2]],
  });
}

describe("trip navigation persistence boundaries", () => {
  it("persists entering off-route and returning on-route", () => {
    const off = applyNavigationTrackingState(trip(), { isOffRoute: true, distanceFromRouteMeters: 100 }, "2026-07-16T10:00:00.000Z");
    expect(off).toMatchObject({ shouldPersist: true, transition: "off-route", trip: { navigationState: { isOffRoute: true } } });
    const on = applyNavigationTrackingState(off.trip, { isOffRoute: false, distanceFromRouteMeters: 5 }, "2026-07-16T10:01:00.000Z");
    expect(on).toMatchObject({ shouldPersist: true, transition: "on-route", trip: { navigationState: { isOffRoute: false, detectedAt: null } } });
  });

  it("does not write for every GPS fluctuation inside the same state", () => {
    const first = applyNavigationTrackingState(trip(), { isOffRoute: false, distanceFromRouteMeters: 4 });
    expect(first.shouldPersist).toBe(false);
  });

  it("restores on-route when the app closes immediately after rejoining", async () => {
    const repository = new IndexedDbTripRepository(new RouteCraftDatabase(new IDBFactory()));
    const off = applyNavigationTrackingState(trip(), { isOffRoute: true, distanceFromRouteMeters: 100 });
    await repository.saveTrip({ ...off.trip, revision: 2 });
    const on = applyNavigationTrackingState(off.trip, { isOffRoute: false, distanceFromRouteMeters: 4 });
    await repository.saveTrip({ ...on.trip, revision: 3 });
    expect((await repository.getActiveTrip())?.navigationState).toMatchObject({ isOffRoute: false });
  });
});
