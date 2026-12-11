import { z } from "zod";
import type { TripRepository } from "@/application/ports/trip-repository.port";
import type { ActiveTrip } from "@/domain/trip/types";

export const ACTIVE_TRIP_STORAGE_KEY = "routecraft:active-trip:v1";
const STORAGE_VERSION = 1;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

const driverPositionSchema = geoPointSchema.extend({
  accuracyMeters: z.number().finite().nonnegative().optional(),
  headingDegrees: z.number().finite().optional(),
  speedMetersPerSecond: z.number().finite().nonnegative().optional(),
  recordedAt: z.string().datetime(),
});

const navigationStepSchema = z.object({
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
});

const tripStopSchema = z.object({
  id: z.string().min(1),
  routePointId: z.string().min(1),
  originalSequence: z.number().int().positive(),
  currentSequence: z.number().int().positive(),
  displayName: z.string().min(1),
  originalAddress: z.string().optional(),
  coordinates: geoPointSchema,
  status: z.enum(["pending", "current", "completed", "skipped"]),
  kind: z.enum(["destination", "return-to-start"]),
  lockedAsFinal: z.boolean(),
  completedAt: z.string().datetime().nullable(),
  skippedAt: z.string().datetime().nullable(),
  metadata: z.object({
    name: z.string().optional(),
    phone: z.string().optional(),
    comment: z.string().optional(),
  }).optional(),
  priority: z.enum(["normal", "high"]).optional(),
  orderConstraint: z.enum(["none", "first", "last", "fixed-position"]).optional(),
  fixedPosition: z.number().int().positive().optional(),
  processedAtSequence: z.number().int().positive().optional(),
  processedBeforeFixedStopIds: z.array(z.string().min(1)).optional(),
  timeWindow: z.object({ start: z.string(), end: z.string() }).optional(),
  serviceDurationMinutes: z.number().int().nonnegative().max(1_440).optional(),
  estimatedArrivalAt: z.string().datetime().optional(),
});

const routeLegSchema = z.object({
  id: z.string().min(1),
  fromStopId: z.string().min(1),
  toStopId: z.string().min(1),
  geometry: z.object({
    type: z.literal("LineString"),
    coordinates: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(2),
  }),
  distanceMeters: z.number().finite().nonnegative(),
  durationSeconds: z.number().finite().nonnegative(),
  navigationSteps: z.array(navigationStepSchema).optional(),
});

const activeTripSchema = z.object({
  id: z.string().min(1),
  revision: z.number().int().positive().default(1),
  status: z.enum(["in-progress", "completed", "cancelled"]),
  routeMode: z.enum(["free-finish", "fixed-finish", "round-trip"]),
  optimizationMode: z.enum(["fast", "balanced", "max"]),
  objective: z.enum(["fastest", "shortest", "balanced"]).optional(),
  plannedStartAt: z.string().datetime({ offset: true }).optional(),
  precedence: z.array(z.object({
    beforeStopId: z.string().min(1),
    afterStopId: z.string().min(1),
  })).optional(),
  source: z.object({
    routePointId: z.string().min(1),
    displayName: z.string().min(1),
    originalAddress: z.string().optional(),
    coordinates: geoPointSchema,
  }),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
  cancelledAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
  currentStopId: z.string().min(1).nullable(),
  stops: z.array(tripStopSchema).min(1).max(101),
  currentLocation: driverPositionSchema.optional(),
  originalRouteDurationSeconds: z.number().finite().nonnegative(),
  originalRouteDistanceMeters: z.number().finite().nonnegative(),
  remainingRouteDurationSeconds: z.number().finite().nonnegative(),
  remainingRouteDistanceMeters: z.number().finite().nonnegative(),
  remainingGeometry: z.array(z.tuple([z.number().finite(), z.number().finite()])),
  remainingNavigationSteps: z.array(navigationStepSchema).optional(),
  routeGeometry: z.array(z.tuple([z.number().finite(), z.number().finite()])).optional(),
  routeLegs: z.array(routeLegSchema).optional(),
  activeLegId: z.string().min(1).nullable().optional(),
  routeMapRevision: z.string().min(1).optional(),
  cameraMode: z.enum(["overview", "next-leg", "stop-detail", "manual", "follow-gps"]).optional(),
  selectedStopId: z.string().min(1).nullable().optional(),
  rebuildCount: z.number().int().nonnegative(),
  navigationState: z.object({
    isOffRoute: z.boolean(),
    distanceFromRouteMeters: z.number().finite().nonnegative(),
    detectedAt: z.string().datetime().nullable(),
  }).optional(),
  offlineMapRegionId: z.string().min(1).optional(),
  lastAction: z.object({
    type: z.enum(["completed", "skipped"]),
    stopId: z.string().min(1),
    previousStatus: z.enum(["current", "pending"]),
    occurredAt: z.string().datetime(),
  }).optional(),
}).superRefine((trip, context) => {
  const currentStops = trip.stops.filter((stop) => stop.status === "current");
  if (trip.status === "in-progress" && currentStops.length > 1) {
    context.addIssue({ code: "custom", path: ["stops"], message: "У поездки может быть только одна текущая остановка." });
  }
  if (trip.currentStopId && !currentStops.some((stop) => stop.id === trip.currentStopId)) {
    context.addIssue({ code: "custom", path: ["currentStopId"], message: "Текущая остановка не найдена." });
  }
});

const persistedTripSchema = z.object({
  version: z.literal(STORAGE_VERSION),
  trip: activeTripSchema,
});

export function parsePersistedActiveTrip(value: unknown): ActiveTrip | null {
  const parsed = persistedTripSchema.safeParse(value);
  return parsed.success ? parsed.data.trip as ActiveTrip : null;
}

export function parseActiveTrip(value: unknown): ActiveTrip | null {
  const parsed = activeTripSchema.safeParse(value);
  return parsed.success ? parsed.data as ActiveTrip : null;
}

export class LocalStorageTripRepository implements TripRepository {
  constructor(private readonly storageOverride?: StorageLike) {}

  private getStorage(): StorageLike {
    if (this.storageOverride) return this.storageOverride;
    return window.localStorage;
  }

  async getActiveTrip(): Promise<ActiveTrip | null> {
    const storage = this.getStorage();
    try {
      const serialized = storage.getItem(ACTIVE_TRIP_STORAGE_KEY);
      if (!serialized) return null;
      const trip = parsePersistedActiveTrip(JSON.parse(serialized) as unknown);
      if (!trip || trip.status !== "in-progress") {
        storage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
        return null;
      }
      return trip;
    } catch {
      try {
        storage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
      } catch {
        // The application remains usable when storage access is denied.
      }
      return null;
    }
  }

  async saveTrip(trip: ActiveTrip): Promise<void> {
    try {
      this.getStorage().setItem(ACTIVE_TRIP_STORAGE_KEY, JSON.stringify({
        version: STORAGE_VERSION,
        trip,
      }));
    } catch {
      // Trip actions remain available in memory when storage is full or disabled.
    }
  }

  async deleteActiveTrip(): Promise<void> {
    try {
      this.getStorage().removeItem(ACTIVE_TRIP_STORAGE_KEY);
    } catch {
      // Nothing else is required when storage is unavailable.
    }
  }
}

export const activeTripRepository = new LocalStorageTripRepository();
