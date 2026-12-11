import type {
  MapArchiveSource,
  OfflineMapMetadataRepository,
} from "@/application/ports/offline-map.port";
import type {
  OfflineMapMetadata,
  OfflineMapRegion,
} from "@/domain/offline-map/types";

interface LocalArchiveStorage {
  hasFile(fileName: string, expectedSize?: number): Promise<boolean>;
}

interface ArchiveSourceResolver {
  resolve(options: {
    localFileName?: string;
    regionId?: string;
    remoteUrl?: string;
    online: boolean;
  }): Promise<MapArchiveSource | null>;
}

export type OfflineMapEvent = (
  event: "offline_map_local_restored" | "offline_map_local_missing" |
    "offline_manifest_unavailable" | "offline_map_source_resolved" |
    "offline_map_local_corrupted" | "offline_map_remote_fallback_used" |
    "offline_map_source_unavailable",
  data?: Record<string, string | number | boolean | null | undefined>,
) => void;

function metadataToRegion(metadata: OfflineMapMetadata): OfflineMapRegion {
  return {
    id: metadata.regionId,
    country: metadata.country ?? "",
    name: metadata.regionName ?? metadata.regionId,
    version: metadata.version,
    url: metadata.url ?? "",
    fileName: metadata.fileName,
    sizeBytes: metadata.sizeBytes,
    sha256: metadata.sha256,
    bounds: metadata.bounds,
    minZoom: metadata.minZoom ?? 0,
    maxZoom: metadata.maxZoom ?? 15,
    available: metadata.available ?? true,
    routeId: metadata.routeId,
    routeRevision: metadata.routeRevision,
    segmentIndex: metadata.segmentIndex,
    legId: metadata.legId,
    fromStopId: metadata.fromStopId,
    toStopId: metadata.toStopId,
    coverage: metadata.coverage,
    expiresAt: metadata.expiresAt,
  };
}

function geometryIsCovered(
  geometry: readonly [number, number][],
  bounds: OfflineMapRegion["bounds"],
  margin = 0.008,
) {
  if (!geometry.length) return false;
  const [west, south, east, north] = bounds;
  return geometry.every(([longitude, latitude]) =>
    longitude >= west + margin && longitude <= east - margin &&
    latitude >= south + margin && latitude <= north - margin,
  );
}

export function offlineMapRegionCoversGeometry(
  region: Pick<OfflineMapRegion, "bounds" | "coverage" | "routeId">,
  geometry: readonly [number, number][],
  zoom?: number,
): boolean {
  if (zoom === undefined) return geometryIsCovered(geometry, region.bounds);
  if (!region.coverage) return region.routeId ? false : geometryIsCovered(geometry, region.bounds);
  const tier = Object.values(region.coverage).find((candidate) => candidate && zoom >= candidate.minZoom && zoom <= candidate.maxZoom);
  return tier ? (tier.zones?.length ? tier.zones : [tier.bounds]).some((bounds) => geometryIsCovered(geometry, bounds, 0)) : false;
}

export function mergeOfflineMapCatalog(
  manifestRegions: OfflineMapRegion[],
  metadata: OfflineMapMetadata[],
) {
  const regions = [...manifestRegions];
  const knownRegionIds = new Set(regions.map((region) => region.id));
  metadata.filter((entry) => entry.status === "installed").forEach((entry) => {
    if (!knownRegionIds.has(entry.regionId)) {
      regions.push(metadataToRegion(entry));
      knownRegionIds.add(entry.regionId);
    }
  });
  return regions;
}

export async function restoreOfflineMapCatalog(options: {
  metadataRepository: OfflineMapMetadataRepository;
  storage: LocalArchiveStorage;
  loadManifest: () => Promise<{ regions: OfflineMapRegion[] }>;
  onEvent?: OfflineMapEvent;
}) {
  let metadata: OfflineMapMetadata[] = [];
  try {
    metadata = await options.metadataRepository.getAll();
  } catch {
    // A broken local catalog must not prevent the remote manifest from loading.
  }
  metadata = await Promise.all(metadata.map(async (entry) => {
    if (entry.status !== "installed") return entry;
    if (await options.storage.hasFile(entry.fileName, entry.sizeBytes)) {
      options.onEvent?.("offline_map_local_restored", { regionId: entry.regionId });
      return entry;
    }
    const missing: OfflineMapMetadata = {
      ...entry,
      status: "failed",
      downloadedBytes: 0,
      updatedAt: new Date().toISOString(),
    };
    await options.metadataRepository.save(missing);
    options.onEvent?.("offline_map_local_missing", { regionId: entry.regionId });
    return missing;
  }));

  let manifestRegions: OfflineMapRegion[] = [];
  try {
    manifestRegions = (await options.loadManifest()).regions;
  } catch {
    options.onEvent?.("offline_manifest_unavailable");
  }

  return {
    metadata,
    regions: mergeOfflineMapCatalog(manifestRegions, metadata),
  };
}

export async function resolveOfflineMapArchive(options: {
  geometry: readonly [number, number][];
  regions: OfflineMapRegion[];
  metadata: OfflineMapMetadata[];
  storage: LocalArchiveStorage;
  archiveSource: ArchiveSourceResolver;
  metadataRepository?: OfflineMapMetadataRepository;
  online: boolean;
  preferredRegionId?: string;
  zoom?: number;
  onEvent?: OfflineMapEvent;
}): Promise<{
  source: MapArchiveSource | null;
  region: OfflineMapRegion | null;
  mode: "local" | "remote" | "none";
  availability: "local-ready" | "local-corrupted" | "local-missing" | "remote-ready" | "remote-unavailable" | "no-offline-coverage" | "none";
  fallbackReason?: "local-corrupted" | "local-missing";
  identity: import("@/domain/offline-map/types").MapArchiveIdentity;
}> {
  const installed = options.preferredRegionId
    ? options.metadata.find((entry) => entry.regionId === options.preferredRegionId && (entry.status === "installed" || entry.status === "corrupted"))
    : options.metadata.find((entry) =>
        (entry.status === "installed" || entry.status === "corrupted") &&
        offlineMapRegionCoversGeometry(entry, options.geometry, options.zoom),
      );
  const localFilePresent = installed
    ? await options.storage.hasFile(installed.fileName, installed.sizeBytes)
    : false;
  const remoteRegion = options.regions.find((entry) => entry.id === options.preferredRegionId)
    ?? options.regions.find((entry) => offlineMapRegionCoversGeometry(entry, options.geometry, options.zoom))
    ?? null;
  const region = installed ? metadataToRegion(installed) : remoteRegion;

  let localFailure: "local-corrupted" | "local-missing" | null = null;
  if (installed?.status === "corrupted") {
    localFailure = "local-corrupted";
  } else if (installed && !localFilePresent) {
    localFailure = "local-missing";
  } else if (installed && localFilePresent) {
    const localSource = await options.archiveSource.resolve({
      localFileName: installed.fileName,
      regionId: installed.regionId,
      online: options.online,
    });
    try {
      if (!localSource) throw new Error("Local source unavailable");
      await localSource.validate?.();
      const identity = {
        mode: "local" as const,
        regionId: installed.regionId,
        version: installed.version,
        fileName: installed.fileName,
        sourceKey: localSource.getKey(),
        url: installed.url,
        revision: installed.revision,
      };
      options.onEvent?.("offline_map_source_resolved", { regionId: installed.regionId, mode: "local", version: installed.version });
      return { source: localSource, region, mode: "local", availability: "local-ready", identity };
    } catch {
      localFailure = "local-corrupted";
      const corrupted = { ...installed, status: "corrupted" as const, updatedAt: new Date().toISOString() };
      await options.metadataRepository?.save(corrupted);
      options.onEvent?.("offline_map_local_corrupted", { regionId: installed.regionId, version: installed.version });
    }
  }

  if (options.online) {
    const remoteSource = await options.archiveSource.resolve({
      remoteUrl: remoteRegion?.available ? remoteRegion.url : undefined,
      online: true,
    });
    try {
      if (!remoteSource) throw new Error("Remote source unavailable");
      await remoteSource.validate?.();
      const remoteIdentityRegionId = remoteRegion?.id ?? region?.id ?? "global";
      const remoteVersion = remoteRegion?.version ?? region?.version ?? "global";
      if (localFailure) options.onEvent?.("offline_map_remote_fallback_used", { regionId: remoteIdentityRegionId, reason: localFailure });
      options.onEvent?.("offline_map_source_resolved", { regionId: remoteIdentityRegionId, mode: "remote", version: remoteVersion });
      return {
        source: remoteSource,
        region: remoteRegion,
        mode: "remote",
        availability: "remote-ready",
        fallbackReason: localFailure ?? undefined,
        identity: {
          mode: "remote",
          regionId: remoteIdentityRegionId,
          version: remoteVersion,
          fileName: remoteRegion?.fileName ?? region?.fileName,
          sourceKey: remoteSource.getKey(),
          url: remoteRegion?.available ? remoteRegion.url : remoteSource.getKey(),
        },
      };
    } catch {
      const failedRegionId = remoteRegion?.id ?? region?.id ?? "global";
      options.onEvent?.("offline_map_source_unavailable", { regionId: failedRegionId, mode: "remote" });
      return { source: null, region, mode: "none", availability: "remote-unavailable", identity: { mode: "none", regionId: failedRegionId } };
    }
  }

  if (!region) {
    options.onEvent?.("offline_map_source_resolved", { regionId: "global", mode: "none" });
    return { source: null, region: null, mode: "none", availability: "no-offline-coverage", identity: { mode: "none", regionId: "global" } };
  }

  options.onEvent?.("offline_map_source_unavailable", { regionId: region.id, mode: "local", reason: localFailure ?? "none" });
  const availability = localFailure ?? "none";
  const mode = "none";
  options.onEvent?.("offline_map_source_resolved", {
    regionId: region.id,
    mode,
  });
  return { source: null, region, mode, availability, identity: { mode: "none", regionId: region.id, version: installed?.version, fileName: installed?.fileName } };
}

export function mapArchiveIdentityKey(identity: import("@/domain/offline-map/types").MapArchiveIdentity): string {
  return [identity.mode, identity.regionId, identity.version, identity.fileName, identity.sourceKey, identity.url, identity.revision]
    .map((value) => value ?? "")
    .join("|");
}
