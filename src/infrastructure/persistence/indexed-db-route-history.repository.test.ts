import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { SavedRoute } from "@/application/models/saved-route.models";
import { RouteCraftDatabase, routeCraftStores } from "./indexed-db/routecraft-database";
import { IndexedDbRouteHistoryRepository } from "./indexed-db-route-history.repository";

function route(id: string, updatedAt: string, pointName = "Адрес клиента"): SavedRoute {
  return {
    id,
    createdAt: "2026-07-16T08:00:00.000Z",
    updatedAt,
    routeMode: "free-finish",
    optimizationMode: "balanced",
    objective: "balanced",
    start: {
      id: `start-${id}`,
      inputValue: "Уфа",
      displayName: "Уфа",
      originalAddress: "Уфа, Республика Башкортостан",
      coordinates: { lat: 54.7351, lon: 55.9587 },
    },
    points: [{
      id: `stop-${id}`,
      inputValue: pointName,
      displayName: pointName,
      originalAddress: "проспект Октября, 10, Уфа",
      coordinates: { lat: 54.744, lon: 55.99 },
    }],
    precedence: [],
  };
}

describe("IndexedDbRouteHistoryRepository", () => {
  it("removes previously stored duplicates caused by a saved-address label", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    await database.put(routeCraftStores.routeHistory, route("old", "2026-07-16T08:48:00.000Z"));
    await database.put(routeCraftStores.routeHistory, route("new", "2026-07-16T08:57:00.000Z", "Главный склад"));
    const repository = new IndexedDbRouteHistoryRepository(database);

    const routes = await repository.getAll();

    expect(routes).toHaveLength(1);
    expect(routes[0].id).toBe("new");
    expect(await database.getAll<SavedRoute>(routeCraftStores.routeHistory)).toHaveLength(1);
  });

  it("serializes simultaneous saves of the same route", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    const repository = new IndexedDbRouteHistoryRepository(database);

    await Promise.all([
      repository.save(route("first", "2026-07-16T08:48:00.000Z")),
      repository.save(route("second", "2026-07-16T08:57:00.000Z")),
    ]);

    expect(await repository.getAll()).toHaveLength(1);
    expect(await database.getAll<SavedRoute>(routeCraftStores.routeHistory)).toHaveLength(1);
  });

  it("removes stored duplicates with geocoder coordinate drift", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    const older = route("old", "2026-07-16T08:48:00.000Z");
    const newer = route("new", "2026-07-16T08:57:00.000Z");
    newer.start.coordinates = { lat: older.start.coordinates.lat + 0.00002, lon: older.start.coordinates.lon - 0.00002 };
    newer.start.originalAddress = "Уфа, Башкортостан";
    await database.put(routeCraftStores.routeHistory, older);
    await database.put(routeCraftStores.routeHistory, newer);
    const repository = new IndexedDbRouteHistoryRepository(database);

    const routes = await repository.getAll();

    expect(routes).toHaveLength(1);
    expect(routes[0].id).toBe("new");
    expect(await database.getAll<SavedRoute>(routeCraftStores.routeHistory)).toHaveLength(1);
  });
});
