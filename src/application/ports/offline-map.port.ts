import type { OfflineMapMetadata, OfflineMapRegion } from "@/domain/offline-map/types";

export interface OfflineMapProvider {
  getRegions(): Promise<OfflineMapRegion[]>;
  findCoveringRegion(geometry: readonly [number, number][]): Promise<OfflineMapRegion | null>;
}

export interface OfflineMapMetadataRepository {
  getAll(): Promise<OfflineMapMetadata[]>;
  get(regionId: string): Promise<OfflineMapMetadata | null>;
  save(metadata: OfflineMapMetadata): Promise<void>;
  delete(regionId: string): Promise<void>;
}

export interface MapArchiveSource {
  getProtocolUrl(): Promise<string>;
  getKey(): string;
  getVectorLayerIds?(): Promise<string[]>;
  validate?(): Promise<void>;
}
