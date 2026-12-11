import { RouteCraftDatabase, routeCraftDatabase, routeCraftStores } from "./indexed-db/routecraft-database";

type OfflineMapJobRecord = {
  key: string;
  version: 1;
  routeId: string;
  routeRevision: string;
  packageId: string;
  updatedAt: string;
};

const keyFor = (routeId: string, routeRevision: string) => `offline-map-job:${routeId}:${routeRevision}`;

export class IndexedDbOfflineMapJobRepository {
  constructor(private readonly database: RouteCraftDatabase) {}
  async get(routeId: string, routeRevision: string): Promise<string | null> {
    const record = await this.database.get<OfflineMapJobRecord>(routeCraftStores.appMetadata, keyFor(routeId, routeRevision));
    return record?.packageId ?? null;
  }
  async save(routeId: string, routeRevision: string, packageId: string): Promise<void> {
    await this.database.put<OfflineMapJobRecord>(routeCraftStores.appMetadata, {
      key: keyFor(routeId, routeRevision),
      version: 1,
      routeId,
      routeRevision,
      packageId,
      updatedAt: new Date().toISOString(),
    });
  }
  async delete(routeId: string, routeRevision: string): Promise<void> {
    await this.database.delete(routeCraftStores.appMetadata, keyFor(routeId, routeRevision));
  }
}

export const offlineMapJobRepository = new IndexedDbOfflineMapJobRepository(routeCraftDatabase);
