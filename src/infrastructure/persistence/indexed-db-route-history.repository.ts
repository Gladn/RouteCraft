import type { SavedRoute } from "@/application/models/saved-route.models";
import type { RouteHistoryRepository } from "@/application/ports/route-history-repository.port";
import {
  createRouteHistoryFingerprint,
  deduplicateRouteHistory,
  loadRouteHistory,
  ROUTE_HISTORY_STORAGE_KEY,
} from "@/presentation/route-planner/services/route-history-storage";
import {
  RouteCraftDatabase,
  routeCraftDatabase,
  routeCraftStores,
} from "./indexed-db/routecraft-database";

const MAX_HISTORY_ITEMS = 50;

export function compactSavedRoute(route: SavedRoute): SavedRoute {
  if (!route.result) return structuredClone(route);
  return {
    ...structuredClone(route),
    result: {
      ...structuredClone(route.result),
      currentGeometry: null,
      variants: undefined,
      activeVariantId: undefined,
    },
  };
}

export class IndexedDbRouteHistoryRepository implements RouteHistoryRepository {
  private migration: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly database: RouteCraftDatabase) {}

  private async migrateLegacy(): Promise<void> {
    if (this.migration) return this.migration;
    this.migration = (async () => {
      if (typeof window === "undefined") return;
      const existing = await this.database.getAll<SavedRoute>(routeCraftStores.routeHistory);
      if (existing.length) return;
      const legacy = loadRouteHistory();
      for (const route of legacy) await this.database.put(routeCraftStores.routeHistory, compactSavedRoute(route));
      try { window.localStorage.removeItem(ROUTE_HISTORY_STORAGE_KEY); } catch { /* Migration already succeeded. */ }
    })();
    return this.migration;
  }

  async getAll(): Promise<SavedRoute[]> {
    await this.migrateLegacy();
    const routes = await this.database.getAll<SavedRoute>(routeCraftStores.routeHistory);
    const unique = deduplicateRouteHistory(routes);
    const retainedIds = new Set(unique.map((route) => route.id));
    await Promise.all(routes
      .filter((route) => !retainedIds.has(route.id))
      .map((route) => this.database.delete(routeCraftStores.routeHistory, route.id)));
    return unique;
  }

  private enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(operation, operation);
    this.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  save(route: SavedRoute): Promise<SavedRoute[]> {
    return this.enqueueWrite(() => this.saveNow(route));
  }

  private async saveNow(route: SavedRoute): Promise<SavedRoute[]> {
    await this.migrateLegacy();
    const routes = await this.getAll();
    const fingerprint = createRouteHistoryFingerprint(route);
    const duplicate = routes.find((item) => createRouteHistoryFingerprint(item) === fingerprint);
    const value = compactSavedRoute(duplicate
      ? { ...route, id: duplicate.id, createdAt: duplicate.createdAt }
      : route);
    await this.database.put(routeCraftStores.routeHistory, value);
    const updated = [value, ...routes.filter((item) => item.id !== value.id)];
    for (const stale of updated.slice(MAX_HISTORY_ITEMS)) {
      await this.database.delete(routeCraftStores.routeHistory, stale.id);
    }
    if (typeof window !== "undefined") window.dispatchEvent(new Event("routecraft:history-changed"));
    return updated.slice(0, MAX_HISTORY_ITEMS);
  }

  delete(id: string): Promise<SavedRoute[]> {
    return this.enqueueWrite(async () => {
      await this.database.delete(routeCraftStores.routeHistory, id);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("routecraft:history-changed"));
      return this.getAll();
    });
  }
}

export const routeHistoryRepository = new IndexedDbRouteHistoryRepository(routeCraftDatabase);
