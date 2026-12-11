import type { TripRepository } from "@/application/ports/trip-repository.port";
import type { ActiveTrip } from "@/domain/trip/types";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import {
  LocalStorageTripRepository,
  parseActiveTrip,
} from "./local-storage-trip.repository";
import {
  RouteCraftDatabase,
  routeCraftDatabase,
  routeCraftStores,
} from "./indexed-db/routecraft-database";

const ACTIVE_TRIP_KEY = "active";

type ActiveTripRecord = {
  key: typeof ACTIVE_TRIP_KEY;
  version: 2 | 3;
  trip: ActiveTrip;
};

function isQuotaFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; cause?: unknown };
  return candidate.name === "QuotaExceededError" || isQuotaFailure(candidate.cause);
}

export class CriticalPersistenceError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "CriticalPersistenceError";
  }
}

export class TripRevisionConflictError extends Error {
  constructor(public readonly storedRevision: number, public readonly attemptedRevision: number) {
    super("Эта поездка была изменена в другой вкладке.");
    this.name = "TripRevisionConflictError";
  }
}

export class IndexedDbTripRepository implements TripRepository {
  constructor(
    private readonly database: RouteCraftDatabase,
    private readonly legacyRepository?: TripRepository,
  ) {}

  async getActiveTrip(): Promise<ActiveTrip | null> {
    try {
      const record = await this.database.get<ActiveTripRecord>(routeCraftStores.activeTrip, ACTIVE_TRIP_KEY);
      if (record) {
        const trip = parseActiveTrip(record.trip);
        if (trip?.status === "in-progress") return trip;
        await this.database.delete(routeCraftStores.activeTrip, ACTIVE_TRIP_KEY);
      }
    } catch (error) {
      console.error(JSON.stringify({ event: "active_trip_read_failed", message: String(error) }));
    }

    const legacyTrip = await this.legacyRepository?.getActiveTrip() ?? null;
    if (!legacyTrip) return null;
    await this.saveTrip(legacyTrip);
    await this.legacyRepository?.deleteActiveTrip();
    return legacyTrip;
  }

  async saveTrip(trip: ActiveTrip): Promise<void> {
    try {
      await this.writeTrip(trip);
    } catch (error) {
      if (error instanceof TripRevisionConflictError) throw error;
      if (isQuotaFailure(error)) {
        try {
          await this.database.clear(routeCraftStores.routeHistory);
          await this.database.clear(routeCraftStores.appMetadata);
          await this.writeTrip(trip);
          console.warn(JSON.stringify({ event: "noncritical_storage_evicted", protectedEntity: "active_trip" }));
          return;
        } catch (retryError) {
          error = retryError;
        }
      }
      trackClientEvent("critical_storage_failure", { entity: "active_trip" });
      console.error(JSON.stringify({ event: "critical_storage_failure", entity: "active_trip", message: String(error) }));
      throw new CriticalPersistenceError(
        "Не удалось безопасно сохранить поездку. Не закрывайте страницу и освободите место на устройстве.",
        error,
      );
    }
  }

  private async writeTrip(trip: ActiveTrip): Promise<void> {
    await this.database.update<ActiveTripRecord>(
      routeCraftStores.activeTrip,
      ACTIVE_TRIP_KEY,
      (current) => {
        const stored = current ? parseActiveTrip(current.trip) : null;
        if (stored) {
          const sameSnapshot = stored.id === trip.id
            && stored.revision === trip.revision
            && stored.updatedAt === trip.updatedAt;
          if (stored.id !== trip.id || (stored.revision >= trip.revision && !sameSnapshot)) {
            throw new TripRevisionConflictError(stored.revision, trip.revision);
          }
        }
        return { key: ACTIVE_TRIP_KEY, version: 3, trip };
      },
    );
  }

  async deleteActiveTrip(): Promise<void> {
    await this.database.delete(routeCraftStores.activeTrip, ACTIVE_TRIP_KEY);
    await this.legacyRepository?.deleteActiveTrip();
  }
}

export const activeTripRepository = new IndexedDbTripRepository(
  routeCraftDatabase,
  new LocalStorageTripRepository(),
);
