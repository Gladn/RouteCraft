import { describe, expect, it, vi } from "vitest";
import type { SavedRoute } from "@/application/models/saved-route.models";
import type { RouteGeometryPort, RouteMatrixPort } from "@/application/ports/routing.port";
import { OptimizeRouteUseCase } from "@/application/use-cases/optimize-route.use-case";
import { mapImportedTable } from "@/domain/import/map-import";
import { inferColumnMapping } from "@/domain/import/normalize-columns";
import { parseCsv } from "@/domain/import/parse-csv";
import { selectXlsxTable } from "@/domain/import/parse-xlsx";
import type { RouteMatrix } from "@/domain/route/route.types";
import {
  buildRemainingRoutePlan,
  completeCurrentStop,
  getCurrentStop,
  skipCurrentStop,
  startTrip,
} from "@/domain/trip/trip-state";
import { InMemorySqliteSharedRouteRepository } from "@/infrastructure/persistence/in-memory-sqlite-shared-route.repository";
import {
  cloneSavedRoute,
  deleteRouteFromHistory,
  loadRouteHistory,
  prepareSavedRouteForRepeat,
  ROUTE_HISTORY_STORAGE_KEY,
  saveRouteToHistory,
} from "@/presentation/route-planner/services/route-history-storage";
import { geocodeImportRows } from "@/presentation/route-planner/services/bulk-geocoding";
import { createSharedRouteSchema } from "@/presentation/sharing/shared-route-schema";

class MemoryStorage {
  private readonly data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const cell = (durationSeconds: number, distanceMeters = durationSeconds * 10) => ({
  durationSeconds,
  distanceMeters,
});

function matrixOfSize(size: number, seconds = 600): RouteMatrix {
  return Array.from({ length: size }, (_, from) => Array.from({ length: size }, (_, to) => (
    from === to ? cell(0, 0) : cell(seconds + Math.abs(from - to) * 10)
  )));
}

function optimizer(matrix: RouteMatrix): OptimizeRouteUseCase {
  const getMatrix = vi.fn(async () => matrix);
  const getRoute = vi.fn(async (points: Array<{ lat: number; lon: number }>) => ({
    coordinates: points.map((point) => [point.lon, point.lat] as [number, number]),
    durationSeconds: Math.max(0, (points.length - 1) * 600),
    distanceMeters: Math.max(0, (points.length - 1) * 5_000),
  }));
  return new OptimizeRouteUseCase(
    { getMatrix } satisfies RouteMatrixPort,
    { getRoute } satisfies RouteGeometryPort,
    100,
  );
}

describe("critical RouteCraft flows", () => {
  it("imports CSV/XLSX, resolves partial geocoding outcomes and produces a route variant", async () => {
    const csv = parseCsv([
      "Адрес;Клиент;Телефон;Комментарий",
      '"Готово, 1";"Клиент A";"+07001";"Первый"',
      '"Несколько, 2";"Клиент B";"+07002";"Уточнить"',
      '"Нет, 3";"Клиент C";"+07003";"Исправить"',
    ].join("\r\n"));
    const rows = mapImportedTable(csv, inferColumnMapping(csv.headers));
    const xlsx = selectXlsxTable([{
      sheet: "Заказы",
      data: [["Адрес", "Клиент", "Телефон"], ["Excel, 4", "Клиент D", "+07004"]],
    }], "orders.xlsx");
    expect(mapImportedTable(xlsx, inferColumnMapping(xlsx.headers))[0].metadata.phone).toBe("+07004");

    const search = vi.fn(async (query: string) => {
      if (query.startsWith("Нет")) return [];
      if (query.startsWith("Несколько")) return [
        { id: "amb-1", displayName: "Вариант 1", lat: 43.2, lon: 76.2, type: null },
        { id: "amb-2", displayName: "Вариант 2", lat: 43.3, lon: 76.3, type: null },
      ];
      if (query === "Исправленный адрес") {
        return [{ id: "fixed", displayName: "Исправленный адрес", lat: 43.4, lon: 76.4, type: null }];
      }
      return [{ id: "ready", displayName: "Готово, 1", lat: 43.1, lon: 76.1, type: null }];
    });
    const geocoded = await geocodeImportRows(rows, {
      signal: new AbortController().signal,
      search,
    });
    expect(geocoded.map((row) => row.status)).toEqual(["resolved", "ambiguous", "not-found"]);

    const ambiguous = geocoded[1];
    const manuallyResolved = {
      ...ambiguous,
      status: "resolved" as const,
      selectedSuggestion: ambiguous.suggestions[1],
      included: true,
    };
    const [fixed] = await geocodeImportRows([{ ...rows[2], address: "Исправленный адрес" }], {
      signal: new AbortController().signal,
      search,
    });
    const accepted = [geocoded[0], manuallyResolved, fixed];
    expect(accepted.every((row) => row.status === "resolved" && row.selectedSuggestion)).toBe(true);
    expect(accepted.map((row) => row.metadata.phone)).toEqual(["+07001", "+07002", "+07003"]);

    const destinations = accepted.map((row) => ({
      lat: row.selectedSuggestion!.lat,
      lon: row.selectedSuggestion!.lon,
    }));
    const result = await optimizer(matrixOfSize(destinations.length + 1)).execute({
      start: { lat: 43, lon: 76 },
      destinations,
      routeMode: "free-finish",
      optimizationMode: "max",
      objective: "balanced",
    });
    expect(result.variants?.length).toBeGreaterThanOrEqual(1);
    expect(result.optimized.orderedPointIndexes).toHaveLength(4);
  });

  it("calculates ETA, service time and an unavoidable time-window violation", async () => {
    const result = await optimizer(matrixOfSize(3, 600)).execute({
      start: { lat: 43, lon: 76 },
      destinations: [{ lat: 43.1, lon: 76.1 }, { lat: 43.2, lon: 76.2 }],
      routeMode: "free-finish",
      optimizationMode: "max",
      objective: "fastest",
      plannedStartAt: "2026-07-14T09:00:00.000Z",
      stops: [
        { id: "a", pointIndex: 1, serviceDurationMinutes: 10 },
        { id: "b", pointIndex: 2, timeWindow: { start: "09:00", end: "09:15" } },
      ],
      precedence: [{ beforeStopId: "a", afterStopId: "b" }],
    });
    const schedule = result.variants?.find((variant) => variant.id === result.activeVariantId)?.schedule;
    expect(schedule?.items).toHaveLength(2);
    expect(schedule?.items[0].serviceDurationSeconds).toBe(600);
    expect(schedule?.items[1].timeWindowViolation).toBe(true);
    expect(schedule?.timeWindowViolations).toBe(1);
    expect(schedule?.expectedFinishAt).toMatch(/^2026-07-14T/);
  });

  it("saves, opens, repeats, duplicates and deletes an optimized route safely", async () => {
    const result = await optimizer(matrixOfSize(3)).execute({
      start: { lat: 43, lon: 76 },
      destinations: [{ lat: 43.1, lon: 76.1 }, { lat: 43.2, lon: 76.2 }],
      routeMode: "free-finish",
      optimizationMode: "max",
    });
    const saved: SavedRoute = {
      id: "route-1",
      createdAt: "2026-07-14T09:00:00.000Z",
      updatedAt: "2026-07-14T09:00:00.000Z",
      routeMode: "free-finish",
      optimizationMode: "max",
      objective: "balanced",
      start: { id: "start", inputValue: "Старт", displayName: "Старт", coordinates: { lat: 43, lon: 76 } },
      points: [
        { id: "a", inputValue: "A", displayName: "A", coordinates: { lat: 43.1, lon: 76.1 } },
        { id: "b", inputValue: "B", displayName: "B", coordinates: { lat: 43.2, lon: 76.2 } },
      ],
      precedence: [],
      selectedOrder: result.optimized.orderedPointIndexes.map((index) => index === 0 ? "start" : ["a", "b"][index - 1]),
      result,
    };
    const storage = new MemoryStorage();
    saveRouteToHistory(saved, storage);
    const [opened] = loadRouteHistory(storage);
    expect(opened.result?.variants?.length).toBeGreaterThanOrEqual(1);

    const repeated = prepareSavedRouteForRepeat(opened);
    expect(repeated.result).toBeUndefined();
    expect(repeated.selectedOrder).toBeUndefined();
    let id = 0;
    const duplicate = cloneSavedRoute(opened, (prefix) => `${prefix}-${++id}`);
    expect(duplicate.id).not.toBe(opened.id);
    expect(duplicate.points[0].id).not.toBe(opened.points[0].id);
    expect(deleteRouteFromHistory(opened.id, storage)).toEqual([]);

    storage.setItem(ROUTE_HISTORY_STORAGE_KEY, "{damaged");
    expect(loadRouteHistory(storage)).toEqual([]);
  });

  it("shares only the public DTO and returns null for an unknown id", async () => {
    const input = createSharedRouteSchema.parse({
      routeMode: "free-finish",
      stops: [
        { sequence: 0, address: "Старт", coordinates: { lat: 43, lon: 76 }, phone: "+7000", comment: "private" },
        { sequence: 1, label: "A", address: "A", coordinates: { lat: 43.1, lon: 76.1 }, phone: "+7001" },
        { sequence: 2, label: "B", address: "B", coordinates: { lat: 43.2, lon: 76.2 }, comment: "private" },
      ],
    });
    const repository = new InMemorySqliteSharedRouteRepository();
    const { id } = await repository.create({ ...input, createdAt: "2026-07-14T09:00:00.000Z" });
    const shared = await repository.getById(id);
    expect(shared?.stops[0]).not.toHaveProperty("phone");
    expect(shared?.stops[0]).not.toHaveProperty("comment");
    expect(await repository.getById("unknown_________________")).toBeNull();
  });

  it("advances trip state and excludes completed/skipped stops from rerouting", () => {
    let trip = startTrip({
      id: "trip-1",
      routeMode: "free-finish",
      optimizationMode: "balanced",
      source: { routePointId: "start", displayName: "Старт", coordinates: { lat: 43, lon: 76 } },
      orderedStops: [
        { routePointId: "a", displayName: "A", coordinates: { lat: 43.1, lon: 76.1 } },
        { routePointId: "b", displayName: "B", coordinates: { lat: 43.2, lon: 76.2 } },
        { routePointId: "c", displayName: "C", coordinates: { lat: 43.3, lon: 76.3 } },
      ],
      routeDurationSeconds: 1_800,
      routeDistanceMeters: 15_000,
      routeGeometry: [],
      startedAt: "2026-07-14T09:00:00.000Z",
    });
    expect(getCurrentStop(trip)?.routePointId).toBe("a");
    trip = completeCurrentStop(trip, "2026-07-14T09:10:00.000Z");
    expect(getCurrentStop(trip)?.routePointId).toBe("b");
    trip = skipCurrentStop(trip, "2026-07-14T09:11:00.000Z");
    expect(getCurrentStop(trip)?.routePointId).toBe("c");
    expect(buildRemainingRoutePlan(trip).stops.map((stop) => stop.routePointId)).toEqual(["c"]);
  });
});
