import { z } from "zod";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import { MAX_EXACT_DESTINATION_COUNT } from "@/domain/route/route.constants";
import type { OptimizationMode, RouteObjective } from "@/domain/route/optimization/types";
import type { PrecedenceConstraint } from "@/domain/route/stop.types";
import type { RouteMode } from "@/domain/route/route.types";
import type { RouteFormPoint } from "../route-planner.types";

const STORAGE_KEY = "routecraft:planner:v1";
const STORAGE_VERSION = 1;

const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

const stopMetadataSchema = z.object({
  name: z.string().optional(),
  phone: z.string().optional(),
  comment: z.string().optional(),
});

const timeWindowSchema = z.object({ start: z.string(), end: z.string() });

const formPointSchema = z.object({
  id: z.string().min(1),
  inputValue: z.string(),
  displayName: z.string(),
  originalAddress: z.string().optional(),
  coordinates: geoPointSchema.nullable(),
  metadata: stopMetadataSchema.optional(),
  priority: z.enum(["normal", "high"]).optional(),
  orderConstraint: z.enum(["none", "first", "last", "fixed-position"]).optional(),
  fixedPosition: z.number().int().positive().optional(),
  timeWindow: timeWindowSchema.optional(),
  serviceDurationMinutes: z.number().int().nonnegative().max(1_440).optional(),
});

const routeGeometrySchema = z.object({
  coordinates: z.array(z.tuple([z.number().finite(), z.number().finite()])),
  durationSeconds: z.number().finite().nonnegative(),
  distanceMeters: z.number().finite().nonnegative(),
  navigationSteps: z.array(z.object({
    id: z.string().min(1).optional(),
    distanceMeters: z.number().finite().nonnegative(),
    durationSeconds: z.number().finite().nonnegative(),
    name: z.string(),
    maneuver: z.object({
      type: z.string(),
      modifier: z.string().optional(),
      location: z.tuple([z.number().finite(), z.number().finite()]),
      bearingBefore: z.number().finite().optional(),
      bearingAfter: z.number().finite().optional(),
      exit: z.number().int().positive().optional(),
    }),
    lanes: z.array(z.object({
      indications: z.array(z.enum([
        "left",
        "slight-left",
        "sharp-left",
        "straight",
        "slight-right",
        "right",
        "sharp-right",
        "uturn",
      ])),
      validity: z.enum(["valid", "invalid", "unknown"]),
      isValid: z.boolean(),
      isActive: z.boolean().optional(),
    })).optional(),
  })).optional(),
});

const routeTotalsSchema = z.object({
  durationSeconds: z.number().finite().nonnegative(),
  distanceMeters: z.number().finite().nonnegative(),
});

const optimizationResultSchema = routeTotalsSchema.extend({
  orderedPointIndexes: z.array(z.number().int().nonnegative()),
  optimizationMode: z.enum(["fast", "balanced", "max"]),
  algorithm: z.enum([
    "haversine-multistart-2opt",
    "road-matrix-multistart-2opt",
    "brute-force",
    "held-karp",
    "deep-search",
  ]),
  optimalityStatus: z.enum(["proven", "best-found", "approximate"]),
  calculationTimeMs: z.number().finite().nonnegative(),
  improvementsFound: z.number().int().nonnegative().optional(),
  diagnostics: z.object({
    statesExplored: z.number().int().nonnegative().optional(),
    approximateMemoryBytes: z.number().finite().nonnegative().optional(),
    iterations: z.number().int().nonnegative().optional(),
  }).optional(),
});

const routeScheduleSchema = z.object({
  plannedStartAt: z.string().datetime(),
  expectedFinishAt: z.string().datetime(),
  totalDurationSeconds: z.number().finite().nonnegative(),
  totalWaitingSeconds: z.number().finite().nonnegative(),
  totalServiceSeconds: z.number().finite().nonnegative(),
  timeWindowViolations: z.number().int().nonnegative(),
  totalLatenessSeconds: z.number().finite().nonnegative(),
  items: z.array(z.object({
    stopId: z.string(),
    pointIndex: z.number().int().positive(),
    arrivalAt: z.string().datetime(),
    serviceStartAt: z.string().datetime(),
    departureAt: z.string().datetime(),
    waitingSeconds: z.number().finite().nonnegative(),
    serviceDurationSeconds: z.number().finite().nonnegative(),
    timeWindow: timeWindowSchema.optional(),
    timeWindowViolation: z.boolean(),
    latenessSeconds: z.number().finite().nonnegative(),
  })),
});

const routeVariantSchema = z.object({
  id: z.string().min(1),
  objective: z.enum(["fastest", "shortest", "balanced"]),
  optimized: optimizationResultSchema,
  geometry: routeGeometrySchema,
  schedule: routeScheduleSchema.nullable(),
});

const planningResultSchema = z.object({
  currentOrder: z.array(z.number().int().nonnegative()),
  current: routeTotalsSchema.nullable(),
  optimized: optimizationResultSchema,
  currentGeometry: routeGeometrySchema.nullable(),
  optimizedGeometry: routeGeometrySchema,
  pointCount: z.number().int().nonnegative(),
  objective: z.enum(["fastest", "shortest", "balanced"]).optional(),
  activeVariantId: z.string().optional(),
  variants: z.array(routeVariantSchema).optional(),
  plannedStartAt: z.string().datetime({ offset: true }).optional(),
});

const snapshotSchema = z.object({
  version: z.literal(STORAGE_VERSION),
  savedAt: z.number().int().nonnegative(),
  start: formPointSchema,
  stops: z.array(formPointSchema).min(2).max(100),
  routeMode: z.enum(["free-finish", "fixed-finish", "round-trip"]),
  optimizationMode: z.enum(["fast", "balanced", "max"]),
  objective: z.enum(["fastest", "shortest", "balanced"]).default("balanced"),
  plannedStartAt: z.string().datetime({ offset: true }).optional(),
  precedence: z.array(z.object({
    beforeStopId: z.string().min(1),
    afterStopId: z.string().min(1),
  })).default([]),
  result: planningResultSchema.nullable(),
});

export type RoutePlannerSnapshot = {
  version: typeof STORAGE_VERSION;
  savedAt: number;
  start: RouteFormPoint;
  stops: RouteFormPoint[];
  routeMode: RouteMode;
  optimizationMode: OptimizationMode;
  objective?: RouteObjective;
  plannedStartAt?: string;
  precedence?: PrecedenceConstraint[];
  result: RoutePlanningResult | null;
};

export function parseRoutePlannerSnapshot(value: unknown): RoutePlannerSnapshot | null {
  const parsed = snapshotSchema.safeParse(value);
  if (!parsed.success) return null;

  if (
    parsed.data.optimizationMode === "max"
    && parsed.data.stops.length > MAX_EXACT_DESTINATION_COUNT
  ) {
    return {
      ...parsed.data,
      optimizationMode: "balanced",
      result: null,
    };
  }

  return parsed.data;
}

export function loadRoutePlannerSnapshot(): RoutePlannerSnapshot | null {
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    return serialized ? parseRoutePlannerSnapshot(JSON.parse(serialized) as unknown) : null;
  } catch {
    return null;
  }
}

export function saveRoutePlannerSnapshot(
  snapshot: Omit<RoutePlannerSnapshot, "version" | "savedAt">,
): void {
  const value: RoutePlannerSnapshot = {
    ...snapshot,
    version: STORAGE_VERSION,
    savedAt: Date.now(),
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...value, result: null }));
    } catch {
      // Storage may be disabled or full. The planner remains usable in memory.
    }
  }
}

export function clearRoutePlannerSnapshot(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be disabled. The in-memory planner state is still reset.
  }
}
