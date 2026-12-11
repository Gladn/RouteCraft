import { describe, expect, it } from "vitest";
import type { SavedRoute } from "@/application/models/saved-route.models";
import {
  cloneSavedRoute,
  createRouteHistoryFingerprint,
  deleteRouteFromHistory,
  loadRouteHistory,
  prepareSavedRouteForRepeat,
  ROUTE_HISTORY_STORAGE_KEY,
  saveRouteToHistory,
} from "./route-history-storage";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const route = (): SavedRoute => ({
  id: "route-1",
  createdAt: "2026-07-14T04:00:00.000Z",
  updatedAt: "2026-07-14T04:00:00.000Z",
  routeMode: "free-finish",
  optimizationMode: "balanced",
  objective: "fastest",
  start: { id: "start", inputValue: "Старт", displayName: "Старт", coordinates: { lat: 1, lon: 1 } },
  points: [
    { id: "a", inputValue: "A", displayName: "A", coordinates: { lat: 2, lon: 2 }, metadata: { name: "Клиент" } },
    { id: "b", inputValue: "B", displayName: "B", coordinates: { lat: 3, lon: 3 } },
  ],
  precedence: [{ beforeStopId: "a", afterStopId: "b" }],
});

describe("route history storage", () => {
  it("saves, restores and deduplicates a route", () => {
    const storage = new MemoryStorage();
    saveRouteToHistory(route(), storage);
    saveRouteToHistory({ ...route(), id: "route-2", updatedAt: "2026-07-14T05:00:00.000Z" }, storage);
    const restored = loadRouteHistory(storage);
    expect(restored).toHaveLength(1);
    expect(restored[0].points[0].metadata?.name).toBe("Клиент");
  });

  it("duplicates with new entity ids and no mutable result/order", () => {
    let counter = 0;
    const cloned = cloneSavedRoute({ ...route(), selectedOrder: ["start", "a", "b"] }, (prefix) => `${prefix}-${++counter}`);
    expect(cloned.id).not.toBe("route-1");
    expect(cloned.points[0].id).not.toBe("a");
    expect(cloned.precedence[0].beforeStopId).toBe(cloned.points[0].id);
    expect(cloned.selectedOrder).toBeUndefined();
    expect(cloned.points).not.toBe(route().points);
  });

  it("prepares a repeat without reusing the cached result or selected order", () => {
    const repeated = prepareSavedRouteForRepeat({
      ...route(),
      selectedOrder: ["start", "a", "b"],
      result: { cached: true } as never,
    });
    expect(repeated.result).toBeUndefined();
    expect(repeated.selectedOrder).toBeUndefined();
    expect(repeated.points).not.toBe(route().points);
  });

  it("deletes a route", () => {
    const storage = new MemoryStorage();
    saveRouteToHistory(route(), storage);
    expect(deleteRouteFromHistory("route-1", storage)).toEqual([]);
  });

  it("recovers from damaged storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(ROUTE_HISTORY_STORAGE_KEY, "{broken");
    expect(loadRouteHistory(storage)).toEqual([]);
    expect(storage.getItem(ROUTE_HISTORY_STORAGE_KEY)).toBeNull();
  });

  it("keeps a valid saved route when only its cached result is damaged", () => {
    const storage = new MemoryStorage();
    storage.setItem(ROUTE_HISTORY_STORAGE_KEY, JSON.stringify({
      version: 1,
      routes: [{ ...route(), result: { unexpected: true } }],
    }));

    const restored = loadRouteHistory(storage);

    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe("route-1");
    expect(restored[0].result).toBeUndefined();
  });

  it.each([
    ["priority", (value: SavedRoute) => { value.points[0].priority = "high"; }],
    ["order constraint", (value: SavedRoute) => { value.points[0].orderConstraint = "first"; }],
    ["fixed position", (value: SavedRoute) => {
      value.points[0].orderConstraint = "fixed-position";
      value.points[0].fixedPosition = 2;
    }],
    ["planned start", (value: SavedRoute) => { value.plannedStartAt = "2026-07-14T13:00:00.000Z"; }],
  ])("distinguishes routes with different %s", (_, mutate) => {
    const first = route();
    const second = structuredClone(first);
    mutate(second);
    expect(createRouteHistoryFingerprint(second)).not.toBe(createRouteHistoryFingerprint(first));
  });

  it("distinguishes reversed precedence rules", () => {
    const first = route();
    const second = { ...route(), precedence: [{ beforeStopId: "b", afterStopId: "a" }] };
    expect(createRouteHistoryFingerprint(second)).not.toBe(createRouteHistoryFingerprint(first));
  });

  it("distinguishes different fixed positions", () => {
    const first = route();
    first.points[0].orderConstraint = "fixed-position";
    first.points[0].fixedPosition = 1;
    const second = structuredClone(first);
    second.points[0].fixedPosition = 2;
    expect(createRouteHistoryFingerprint(second)).not.toBe(createRouteHistoryFingerprint(first));
  });

  it("does not depend on precedence array order", () => {
    const first = {
      ...route(),
      precedence: [
        { beforeStopId: "a", afterStopId: "b" },
        { beforeStopId: "a", afterStopId: "c" },
      ],
      points: [...route().points, {
        id: "c",
        inputValue: "C",
        displayName: "C",
        coordinates: { lat: 4, lon: 4 },
      }],
    } satisfies SavedRoute;
    const second = { ...structuredClone(first), precedence: [...first.precedence].reverse() };
    expect(createRouteHistoryFingerprint(second)).toBe(createRouteHistoryFingerprint(first));
  });

  it("produces the same fingerprint for semantically identical routes with new entity ids", () => {
    const first = { ...route(), selectedOrder: ["start", "a", "b"] };
    let counter = 0;
    const cloned = cloneSavedRoute(first, (prefix) => `${prefix}-${++counter}`);
    cloned.selectedOrder = [cloned.start.id, ...cloned.points.map((point) => point.id)];
    expect(createRouteHistoryFingerprint(cloned)).toBe(createRouteHistoryFingerprint(first));
  });

  it("treats a different calculated order as the same route definition", () => {
    const first = { ...route(), selectedOrder: ["start", "a", "b"] };
    const second = { ...route(), selectedOrder: ["start", "b", "a"] };
    expect(createRouteHistoryFingerprint(second)).toBe(createRouteHistoryFingerprint(first));
  });

  it("does not create a new route when a point is saved under a custom favorite name", () => {
    const first = route();
    first.points[0].originalAddress = "ул. Абая, 127, Алматы";
    const second = structuredClone(first);
    second.points[0].inputValue = "Главный склад";
    second.points[0].displayName = "Главный склад";

    expect(createRouteHistoryFingerprint(second)).toBe(createRouteHistoryFingerprint(first));
  });

  it("treats geocoder address wording changes as the same route", () => {
    const first = route();
    first.start.originalAddress = "улица Каблиса жырау, 147, Алматы";
    const second = structuredClone(first);
    second.start.originalAddress = "Каблиса жырау улица 147, Алматы";
    second.start.inputValue = "Каблиса жырау 147";
    second.start.displayName = "Каблиса жырау улица 147";

    expect(createRouteHistoryFingerprint(second)).toBe(createRouteHistoryFingerprint(first));
  });

  it("treats small geocoder coordinate drift as the same route", () => {
    const first = route();
    const second = structuredClone(first);
    second.start.coordinates = { lat: 1.00002, lon: 0.99998 };
    second.points[0].coordinates = { lat: 2.00002, lon: 1.99998 };

    expect(createRouteHistoryFingerprint(second)).toBe(createRouteHistoryFingerprint(first));
  });

  it("keeps routes with meaningfully different coordinates separate", () => {
    const first = route();
    const second = structuredClone(first);
    second.points[0].coordinates = { lat: 2.001, lon: 2.001 };

    expect(createRouteHistoryFingerprint(second)).not.toBe(createRouteHistoryFingerprint(first));
  });

  it("keeps the original business-stop order in history semantics", () => {
    const first = route();
    const second = { ...route(), points: [...route().points].reverse() };
    expect(createRouteHistoryFingerprint(second)).not.toBe(createRouteHistoryFingerprint(first));
  });

  it("does not merge routes that differ only by planning constraints", () => {
    const storage = new MemoryStorage();
    saveRouteToHistory(route(), storage);
    const prioritized = route();
    prioritized.id = "route-priority";
    prioritized.points[0].priority = "high";
    saveRouteToHistory(prioritized, storage);
    expect(loadRouteHistory(storage)).toHaveLength(2);
  });

  it("replaces a recalculated route instead of adding a history duplicate", () => {
    const storage = new MemoryStorage();
    saveRouteToHistory({ ...route(), selectedOrder: ["start", "a", "b"] }, storage);
    saveRouteToHistory({
      ...route(),
      id: "route-recalculated",
      updatedAt: "2026-07-15T05:00:00.000Z",
      selectedOrder: ["start", "b", "a"],
    }, storage);
    const restored = loadRouteHistory(storage);
    expect(restored).toHaveLength(1);
    expect(restored[0].selectedOrder).toEqual(["start", "b", "a"]);
    expect(restored[0].updatedAt).toBe("2026-07-15T05:00:00.000Z");
  });

  it("collapses duplicates already stored by an older fingerprint", () => {
    const storage = new MemoryStorage();
    storage.setItem(ROUTE_HISTORY_STORAGE_KEY, JSON.stringify({
      version: 1,
      routes: [
        { ...route(), id: "older", selectedOrder: ["start", "a", "b"] },
        { ...route(), id: "newest", updatedAt: "2026-07-15T05:00:00.000Z", selectedOrder: ["start", "b", "a"] },
      ],
    }));
    const restored = loadRouteHistory(storage);
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe("newest");
  });
});
