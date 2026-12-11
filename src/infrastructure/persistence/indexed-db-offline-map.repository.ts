import type { OfflineMapMetadataRepository } from "@/application/ports/offline-map.port";
import type { OfflineMapMetadata } from "@/domain/offline-map/types";
import { RouteCraftDatabase, routeCraftDatabase, routeCraftStores } from "./indexed-db/routecraft-database";

export class IndexedDbOfflineMapMetadataRepository implements OfflineMapMetadataRepository {
  constructor(private readonly database: RouteCraftDatabase) {}
  async getAll(): Promise<OfflineMapMetadata[]> { return this.database.getAll(routeCraftStores.offlineMaps); }
  async get(regionId: string): Promise<OfflineMapMetadata | null> { return await this.database.get(routeCraftStores.offlineMaps, regionId) ?? null; }
  async save(metadata: OfflineMapMetadata): Promise<void> { await this.database.put(routeCraftStores.offlineMaps, metadata); }
  async delete(regionId: string): Promise<void> { await this.database.delete(routeCraftStores.offlineMaps, regionId); }
}

export const offlineMapMetadataRepository = new IndexedDbOfflineMapMetadataRepository(routeCraftDatabase);
