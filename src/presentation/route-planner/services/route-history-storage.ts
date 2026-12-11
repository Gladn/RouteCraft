import { z } from "zod";
import type { PersistedRouteHistory, SavedRoute } from "@/application/models/saved-route.models";
import { parseRoutePlannerSnapshot } from "./route-planner-storage";

export const ROUTE_HISTORY_STORAGE_KEY = "routecraft:history:v1";
export const ROUTE_HISTORY_CHANGED_EVENT = "routecraft:history-changed";
const MAX_HISTORY_ITEMS = 50;

const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

const savedPointSchema = z.object({
  id: z.string().min(1),
  inputValue: z.string(),
  displayName: z.string().min(1),
  originalAddress: z.string().optional(),
  coordinates: geoPointSchema,
  metadata: z.object({ name: z.string().optional(), phone: z.string().optional(), comment: z.string().optional() }).optional(),
  priority: z.enum(["normal", "high"]).optional(),
  orderConstraint: z.enum(["none", "first", "last", "fixed-position"]).optional(),
  fixedPosition: z.number().int().positive().optional(),
  timeWindow: z.object({ start: z.string(), end: z.string() }).optional(),
  serviceDurationMinutes: z.number().int().nonnegative().max(1_440).optional(),
});

const savedRouteSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  routeMode: z.enum(["free-finish", "fixed-finish", "round-trip"]),
  optimizationMode: z.enum(["fast", "balanced", "max"]),
  objective: z.enum(["fastest", "shortest", "balanced"]),
  start: savedPointSchema,
  points: z.array(savedPointSchema).min(2).max(100),
  precedence: z.array(z.object({ beforeStopId: z.string(), afterStopId: z.string() })).default([]),
  plannedStartAt: z.string().datetime({ offset: true }).optional(),
  selectedOrder: z.array(z.string()).optional(),
  result: z.unknown().optional(),
});

const historySchema = z.object({
  version: z.literal(1),
  routes: z.array(savedRouteSchema).max(MAX_HISTORY_ITEMS),
});

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storageOrDefault(storage?: StorageLike): StorageLike {
  if (storage) return storage;
  return window.localStorage;
}

export function loadRouteHistory(storage?: StorageLike): SavedRoute[] {
  const target = storageOrDefault(storage);
  try {
    const serialized = target.getItem(ROUTE_HISTORY_STORAGE_KEY);
    if (!serialized) return [];
    const parsed = historySchema.safeParse(JSON.parse(serialized) as unknown);
    if (!parsed.success) {
      target.removeItem(ROUTE_HISTORY_STORAGE_KEY);
      return [];
    }
    const routes = parsed.data.routes.map((route) => {
      if (!route.result) return route as SavedRoute;
      const validated = parseRoutePlannerSnapshot({
        version: 1,
        savedAt: Date.parse(route.updatedAt),
        start: route.start,
        stops: route.points,
        routeMode: route.routeMode,
        optimizationMode: route.optimizationMode,
        objective: route.objective,
        plannedStartAt: route.plannedStartAt,
        precedence: route.precedence,
        result: route.result,
      });
      return { ...route, result: validated?.result ?? undefined } as SavedRoute;
    });
    return deduplicateRouteHistory(routes);
  } catch {
    try { target.removeItem(ROUTE_HISTORY_STORAGE_KEY); } catch { /* Storage is unavailable. */ }
    return [];
  }
}

export function createRouteHistoryFingerprint(route: SavedRoute): string {
  const pointTokenById = new Map(route.points.map((point, index) => [point.id, `point:${index + 1}`]));
  const tokenForId = (id: string): string => {
    if (id === route.start.id) return "start";
    return pointTokenById.get(id) ?? `unknown:${id}`;
  };
  const pointValue = (point: SavedRoute["start"]) => ({
    // Geocoders can return slightly different coordinates and address wording for
    // the same selected place. History identity is geographical, so discard the
    // volatile label and quantize coordinates to roughly ten metres.
    coordinates: [
      Math.round(point.coordinates.lat * 10_000),
      Math.round(point.coordinates.lon * 10_000),
    ],
    metadata: {
      name: point.metadata?.name ?? null,
      phone: point.metadata?.phone ?? null,
      comment: point.metadata?.comment ?? null,
    },
    priority: point.priority ?? "normal",
    orderConstraint: point.orderConstraint ?? "none",
    fixedPosition: point.orderConstraint === "fixed-position" ? point.fixedPosition ?? null : null,
    timeWindow: point.timeWindow
      ? { start: point.timeWindow.start, end: point.timeWindow.end }
      : null,
    serviceDurationMinutes: point.serviceDurationMinutes ?? 0,
  });
  const precedence = route.precedence
    .map((rule) => `${tokenForId(rule.beforeStopId)}>${tokenForId(rule.afterStopId)}`)
    .sort();

  return JSON.stringify({
    routeMode: route.routeMode,
    optimizationMode: route.optimizationMode,
    objective: route.objective,
    start: pointValue(route.start),
    points: route.points.map(pointValue),
    precedence,
    plannedStartAt: route.plannedStartAt ? new Date(route.plannedStartAt).toISOString() : null,
    // Selected order and result are derived calculation data. Recalculation updates
    // the existing history item instead of creating a duplicate route definition.
  });
}

export function deduplicateRouteHistory(routes: readonly SavedRoute[]): SavedRoute[] {
  const fingerprints = new Set<string>();
  return [...routes]
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .filter((route) => {
      const fingerprint = createRouteHistoryFingerprint(route);
      if (fingerprints.has(fingerprint)) return false;
      fingerprints.add(fingerprint);
      return true;
    });
}

function notifyHistoryChanged(storage?: StorageLike): void {
  if (!storage && typeof window !== "undefined") window.dispatchEvent(new Event(ROUTE_HISTORY_CHANGED_EVENT));
}

export function saveRouteToHistory(route: SavedRoute, storage?: StorageLike): SavedRoute[] {
  const target = storageOrDefault(storage);
  const current = loadRouteHistory(target);
  const fingerprint = createRouteHistoryFingerprint(route);
  const duplicateIndex = current.findIndex((item) => createRouteHistoryFingerprint(item) === fingerprint);
  const next = duplicateIndex >= 0
    ? [{ ...route, id: current[duplicateIndex].id, createdAt: current[duplicateIndex].createdAt }, ...current.filter((_, index) => index !== duplicateIndex)]
    : [route, ...current];
  const payload: PersistedRouteHistory = { version: 1, routes: next.slice(0, MAX_HISTORY_ITEMS) };
  try { target.setItem(ROUTE_HISTORY_STORAGE_KEY, JSON.stringify(payload)); } catch { /* History is best-effort. */ }
  notifyHistoryChanged(storage);
  return payload.routes;
}

export function deleteRouteFromHistory(id: string, storage?: StorageLike): SavedRoute[] {
  const target = storageOrDefault(storage);
  const routes = loadRouteHistory(target).filter((route) => route.id !== id);
  try { target.setItem(ROUTE_HISTORY_STORAGE_KEY, JSON.stringify({ version: 1, routes } satisfies PersistedRouteHistory)); } catch { /* Storage is unavailable. */ }
  notifyHistoryChanged(storage);
  return routes;
}

export function cloneSavedRoute(route: SavedRoute, createId: (prefix: string) => string): SavedRoute {
  const now = new Date().toISOString();
  const idMap = new Map(route.points.map((point) => [point.id, createId("stop")]));
  return {
    ...structuredClone(route),
    id: createId("route"),
    createdAt: now,
    updatedAt: now,
    start: { ...structuredClone(route.start), id: createId("start") },
    points: route.points.map((point) => ({ ...structuredClone(point), id: idMap.get(point.id)! })),
    precedence: route.precedence.map((rule) => ({
      beforeStopId: idMap.get(rule.beforeStopId) ?? rule.beforeStopId,
      afterStopId: idMap.get(rule.afterStopId) ?? rule.afterStopId,
    })),
    selectedOrder: undefined,
    result: undefined,
  };
}

export function prepareSavedRouteForRepeat(route: SavedRoute): SavedRoute {
  return {
    ...structuredClone(route),
    selectedOrder: undefined,
    result: undefined,
  };
}
