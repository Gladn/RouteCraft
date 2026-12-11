import { z } from "zod";
import {
  MAX_BALANCED_DESTINATION_COUNT,
  MAX_FAST_DESTINATION_COUNT,
  MIN_DESTINATION_COUNT,
  MAX_ROUTE_POINT_COUNT,
  MIN_GEOMETRY_POINT_COUNT,
  MIN_ROUTE_POINT_COUNT,
  OPTIMIZATION_DESTINATION_LIMITS,
} from "@/domain/route/route.constants";

export const addressQuerySchema = z.string().trim().min(3).max(200);

export const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

export const roadRoutePointsSchema = z
  .array(geoPointSchema)
  .min(MIN_ROUTE_POINT_COUNT)
  .max(MAX_BALANCED_DESTINATION_COUNT + 1);

export const routeGeometryPointsSchema = z
  .array(geoPointSchema)
  .min(MIN_GEOMETRY_POINT_COUNT)
  .max(MAX_ROUTE_POINT_COUNT);

export const routeModeSchema = z.enum(["free-finish", "fixed-finish", "round-trip"]);
export const optimizationModeSchema = z.enum(["fast", "balanced", "max"]);
export const routeObjectiveSchema = z.enum(["fastest", "shortest", "balanced"]);

export const createOfflineMapPackageRequestSchema = z.object({
  routeId: z.string().trim().min(1).max(160).regex(/^[a-zA-Z0-9:_-]+$/),
  routeRevision: z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9:._-]+$/),
  geometry: z.object({
    type: z.literal("LineString"),
    coordinates: z.array(z.tuple([
      z.number().finite().min(-180).max(180),
      z.number().finite().min(-90).max(90),
    ])).min(2).max(20_000),
  }),
  stops: z.array(z.object({
    id: z.string().trim().min(1).max(160),
    coordinates: geoPointSchema,
  })).min(1).max(MAX_FAST_DESTINATION_COUNT + 1),
});

const stopMetadataSchema = z.object({
  name: z.string().trim().max(160).optional(),
  phone: z.string().trim().max(80).optional(),
  comment: z.string().trim().max(1_000).optional(),
});

const timeWindowSchema = z.object({
  start: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
}).refine((window) => window.start < window.end, {
  message: "Начало временного окна должно быть раньше его окончания.",
});

const routeStopOptionsSchema = z.object({
  id: z.string().min(1).max(160),
  pointIndex: z.number().int().positive(),
  metadata: stopMetadataSchema.optional(),
  priority: z.enum(["normal", "high"]).optional(),
  orderConstraint: z.enum(["none", "first", "last", "fixed-position"]).optional(),
  fixedPosition: z.number().int().positive().optional(),
  timeWindow: timeWindowSchema.optional(),
  serviceDurationMinutes: z.number().int().min(0).max(1_440).optional(),
});

const precedenceConstraintSchema = z.object({
  beforeStopId: z.string().min(1).max(160),
  afterStopId: z.string().min(1).max(160),
});

export const optimizeRouteRequestSchema = z.object({
  routeMode: routeModeSchema,
  optimizationMode: optimizationModeSchema,
  start: geoPointSchema,
  destinations: z.array(geoPointSchema).max(MAX_FAST_DESTINATION_COUNT),
  fixedFinish: geoPointSchema.optional(),
  objective: routeObjectiveSchema.default("balanced"),
  stops: z.array(routeStopOptionsSchema).max(MAX_FAST_DESTINATION_COUNT).optional(),
  precedence: z.array(precedenceConstraintSchema).max(MAX_FAST_DESTINATION_COUNT * 2).default([]),
  plannedStartAt: z.string().datetime({ offset: true }).optional(),
}).superRefine((input, context) => {
  const destinationCount = input.destinations.length + (input.fixedFinish ? 1 : 0);
  const maximum = OPTIMIZATION_DESTINATION_LIMITS[input.optimizationMode];
  if (destinationCount < MIN_DESTINATION_COUNT || destinationCount > maximum) {
    context.addIssue({
      code: "custom",
      path: ["destinations"],
      message: `Допустимо от ${MIN_DESTINATION_COUNT} до ${maximum} адресов.`,
    });
  }
  if (input.routeMode === "fixed-finish" && !input.fixedFinish) {
    context.addIssue({ code: "custom", path: ["fixedFinish"], message: "Укажите фиксированный финиш." });
  }
  if (input.routeMode !== "fixed-finish" && input.fixedFinish) {
    context.addIssue({ code: "custom", path: ["fixedFinish"], message: "Финиш допустим только в фиксированном режиме." });
  }
  if (input.stops && input.stops.length !== destinationCount) {
    context.addIssue({
      code: "custom",
      path: ["stops"],
      message: "Настройки остановок не соответствуют количеству адресов.",
    });
  }
  if (input.stops) {
    const pointIndexes = new Set(input.stops.map((stop) => stop.pointIndex));
    if (pointIndexes.size !== input.stops.length) {
      context.addIssue({ code: "custom", path: ["stops"], message: "Настройки одной остановки указаны несколько раз." });
    }
    if (input.stops.some((stop) => stop.pointIndex > destinationCount)) {
      context.addIssue({ code: "custom", path: ["stops"], message: "Настройки содержат неизвестную остановку." });
    }
    if (input.stops.some((stop) => stop.timeWindow) && !input.plannedStartAt) {
      context.addIssue({ code: "custom", path: ["plannedStartAt"], message: "Для временных окон укажите время начала маршрута." });
    }
  }
  const hasScheduleRules = Boolean(input.plannedStartAt) || Boolean(input.stops?.some((stop) => (
    stop.timeWindow || (stop.serviceDurationMinutes ?? 0) > 0
  )));
  if (input.optimizationMode === "fast" && hasScheduleRules && destinationCount > 30) {
    context.addIssue({
      code: "custom",
      path: ["destinations"],
      message: "Расписание в быстром режиме поддерживается максимум для 30 адресов.",
    });
  }
});
