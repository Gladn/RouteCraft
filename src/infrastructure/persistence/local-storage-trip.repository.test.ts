import { describe, expect, it } from "vitest";
import { finishTrip, startTrip } from "@/domain/trip/trip-state";
import {
  ACTIVE_TRIP_STORAGE_KEY,
  LocalStorageTripRepository,
  type StorageLike,
} from "./local-storage-trip.repository";

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const createTrip = () => startTrip({
  id: "stored-trip",
  routeMode: "free-finish",
  optimizationMode: "balanced",
  source: { routePointId: "s", displayName: "Старт", coordinates: { lat: 1, lon: 1 } },
  orderedStops: [{ routePointId: "a", displayName: "A", coordinates: { lat: 2, lon: 2 } }],
  routeDurationSeconds: 100,
  routeDistanceMeters: 1000,
  routeGeometry: [],
  startedAt: "2026-07-13T12:00:00.000Z",
});

describe("LocalStorageTripRepository", () => {
  it("восстанавливает активную поездку", async () => {
    const repository = new LocalStorageTripRepository(new MemoryStorage());
    await repository.saveTrip(createTrip());
    expect((await repository.getActiveTrip())?.id).toBe("stored-trip");
  });

  it("поврежденный payload не ломает приложение и удаляется", async () => {
    const storage = new MemoryStorage();
    storage.setItem(ACTIVE_TRIP_STORAGE_KEY, "{broken");
    const repository = new LocalStorageTripRepository(storage);
    expect(await repository.getActiveTrip()).toBeNull();
    expect(storage.getItem(ACTIVE_TRIP_STORAGE_KEY)).toBeNull();
  });

  it("завершенная поездка больше не считается активной", async () => {
    const repository = new LocalStorageTripRepository(new MemoryStorage());
    await repository.saveTrip(finishTrip(createTrip(), "2026-07-13T13:00:00.000Z"));
    expect(await repository.getActiveTrip()).toBeNull();
  });
});

