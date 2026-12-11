import type {
  TripSettings,
  TripSettingsRepository,
} from "@/application/ports/trip-settings.repository";
import {
  RouteCraftDatabase,
  routeCraftDatabase,
  routeCraftStores,
} from "./indexed-db/routecraft-database";

const SETTINGS_KEY = "trip-settings";
const KEEP_AWAKE_CACHE_KEY = "routecraft:keep-screen-awake";
export const DEFAULT_TRIP_SETTINGS: TripSettings = { keepScreenAwakeDuringTrip: true };

type TripSettingsRecord = TripSettings & {
  key: typeof SETTINGS_KEY;
  version: 1;
  updatedAt: string;
};

export function getCachedKeepScreenAwakePreference(storage?: Pick<Storage, "getItem">): boolean {
  try {
    const source = storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);
    const value = source?.getItem(KEEP_AWAKE_CACHE_KEY);
    return value === null || value === undefined ? DEFAULT_TRIP_SETTINGS.keepScreenAwakeDuringTrip : value === "true";
  } catch {
    return DEFAULT_TRIP_SETTINGS.keepScreenAwakeDuringTrip;
  }
}

export class IndexedDbTripSettingsRepository implements TripSettingsRepository {
  constructor(
    private readonly database: RouteCraftDatabase,
    private readonly storage?: Pick<Storage, "getItem" | "setItem">,
  ) {}

  async get(): Promise<TripSettings> {
    const record = await this.database.get<TripSettingsRecord>(routeCraftStores.appMetadata, SETTINGS_KEY);
    if (!record || typeof record.keepScreenAwakeDuringTrip !== "boolean") {
      return { keepScreenAwakeDuringTrip: getCachedKeepScreenAwakePreference(this.storage) };
    }
    return { keepScreenAwakeDuringTrip: record.keepScreenAwakeDuringTrip };
  }

  async save(settings: TripSettings): Promise<void> {
    await this.database.put<TripSettingsRecord>(routeCraftStores.appMetadata, {
      key: SETTINGS_KEY,
      version: 1,
      keepScreenAwakeDuringTrip: settings.keepScreenAwakeDuringTrip,
      updatedAt: new Date().toISOString(),
    });
    const storage = this.storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);
    storage?.setItem(KEEP_AWAKE_CACHE_KEY, String(settings.keepScreenAwakeDuringTrip));
  }
}

export const tripSettingsRepository = new IndexedDbTripSettingsRepository(routeCraftDatabase);
