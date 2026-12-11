import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { RouteCraftDatabase } from "./indexed-db/routecraft-database";
import {
  getCachedKeepScreenAwakePreference,
  IndexedDbTripSettingsRepository,
} from "./indexed-db-trip-settings.repository";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe("IndexedDbTripSettingsRepository", () => {
  it("defaults keep-awake to enabled for an explicit trip start", async () => {
    const repository = new IndexedDbTripSettingsRepository(new RouteCraftDatabase(new IDBFactory()), memoryStorage());
    await expect(repository.get()).resolves.toEqual({ keepScreenAwakeDuringTrip: true });
  });

  it("persists a manually disabled preference", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    const storage = memoryStorage();
    const repository = new IndexedDbTripSettingsRepository(database, storage);
    await repository.save({ keepScreenAwakeDuringTrip: false });
    await expect(new IndexedDbTripSettingsRepository(database, storage).get()).resolves.toEqual({ keepScreenAwakeDuringTrip: false });
    expect(getCachedKeepScreenAwakePreference(storage)).toBe(false);
  });

  it("stores only the preference and never a WakeLockSentinel", async () => {
    const database = new RouteCraftDatabase(new IDBFactory());
    const repository = new IndexedDbTripSettingsRepository(database, memoryStorage());
    await repository.save({ keepScreenAwakeDuringTrip: true });
    const value = await repository.get();
    expect(value).toEqual({ keepScreenAwakeDuringTrip: true });
    expect(JSON.stringify(value)).not.toContain("sentinel");
  });

  it("falls back safely when browser preference storage is blocked", () => {
    const blockedStorage = {
      getItem: () => { throw new DOMException("Denied", "SecurityError"); },
    };
    expect(getCachedKeepScreenAwakePreference(blockedStorage)).toBe(true);
  });
});
