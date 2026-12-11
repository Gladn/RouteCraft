import type { OfflineMapMetadataRepository } from "@/application/ports/offline-map.port";
import type {
  OfflineMapDownloadProgress,
  OfflineMapMetadata,
  OfflineMapRegion,
} from "@/domain/offline-map/types";

type TransactionalMapStorage = {
  download(
    region: OfflineMapRegion,
    signal: AbortSignal,
    onProgress: (progress: OfflineMapDownloadProgress) => void,
    targetFileName?: string,
  ): Promise<{ downloadedBytes: number; expiresAt?: string }>;
  copyFile(sourceFileName: string, targetFileName: string, signal: AbortSignal): Promise<void>;
  remove(fileName: string): Promise<void>;
  ensureCapacity(additionalBytes: number): Promise<void>;
};

type MapEvent = (
  event: "offline_map_update_started" | "offline_map_update_completed" |
    "offline_map_update_failed" | "offline_map_previous_version_retained",
  properties?: Record<string, string | number | boolean | null | undefined>,
) => void;

function regionMetadata(
  region: OfflineMapRegion,
  status: OfflineMapMetadata["status"],
  fileName = region.fileName,
): OfflineMapMetadata {
  return {
    regionId: region.id,
    regionName: region.name,
    country: region.country,
    version: region.version,
    fileName,
    sizeBytes: region.sizeBytes,
    sha256: region.sha256,
    updatedAt: new Date().toISOString(),
    status,
    bounds: region.bounds,
    minZoom: region.minZoom,
    maxZoom: region.maxZoom,
    url: region.url,
    available: region.available,
    routeId: region.routeId,
    routeRevision: region.routeRevision,
    segmentIndex: region.segmentIndex,
    legId: region.legId,
    fromStopId: region.fromStopId,
    toStopId: region.toStopId,
    coverage: region.coverage,
    expiresAt: region.expiresAt,
  };
}

function protectedTargetFileName(region: OfflineMapRegion, previous?: OfflineMapMetadata | null): string {
  if (previous?.status !== "installed" || previous.fileName !== region.fileName) return region.fileName;
  const safeVersion = region.version.replace(/[^a-zA-Z0-9._-]+/g, "-");
  return region.fileName.endsWith(".pmtiles")
    ? `${region.fileName.slice(0, -".pmtiles".length)}-${safeVersion}.pmtiles`
    : `${region.fileName}-${safeVersion}`;
}

export async function installOfflineMapTransactionally(options: {
  region: OfflineMapRegion;
  metadataRepository: OfflineMapMetadataRepository;
  storage: TransactionalMapStorage;
  validate: (fileName: string, region: OfflineMapRegion) => Promise<void>;
  signal: AbortSignal;
  onProgress: (progress: OfflineMapDownloadProgress) => void;
  onEvent?: MapEvent;
}): Promise<OfflineMapMetadata> {
  const previous = await options.metadataRepository.get(options.region.id);
  const previousIsWorking = previous?.status === "installed";
  const targetFileName = protectedTargetFileName(options.region, previous);
  const partialFileName = `${targetFileName}.partial`;
  const startedAt = new Date().toISOString();
  const pending = {
    version: options.region.version,
    fileName: targetFileName,
    partialFileName,
    sizeBytes: options.region.sizeBytes,
    sha256: options.region.sha256,
    url: options.region.url,
    startedAt,
  };
  const downloading = previousIsWorking
    ? { ...previous, pendingInstallation: pending, updatedAt: startedAt }
    : { ...regionMetadata(options.region, "downloading", targetFileName), pendingInstallation: pending };
  await options.metadataRepository.save(downloading);
  options.onEvent?.("offline_map_update_started", {
    regionId: options.region.id,
    fromVersion: previousIsWorking ? previous.version : null,
    toVersion: options.region.version,
  });

  try {
    const download = await options.storage.download(
      options.region,
      options.signal,
      options.onProgress,
      partialFileName,
    );
    await options.validate(partialFileName, options.region);
    await options.storage.ensureCapacity(options.region.sizeBytes);
    await options.storage.copyFile(partialFileName, targetFileName, options.signal);
    await options.validate(targetFileName, options.region);
    const installed: OfflineMapMetadata = {
      ...regionMetadata(options.region, "installed", targetFileName),
      expiresAt: download.expiresAt ?? options.region.expiresAt,
      installedAt: new Date().toISOString(),
      revision: (previous?.revision ?? 0) + 1,
    };
    await options.metadataRepository.save(installed);
    if (previousIsWorking && previous.fileName !== installed.fileName) {
      await options.storage.remove(previous.fileName).catch(() => undefined);
    }
    await options.storage.remove(partialFileName).catch(() => undefined);
    options.onEvent?.("offline_map_update_completed", {
      regionId: options.region.id,
      version: options.region.version,
    });
    return installed;
  } catch (error) {
    await options.storage.remove(partialFileName).catch(() => undefined);
    if (previousIsWorking) {
      if (previous.fileName !== targetFileName) {
        await options.storage.remove(targetFileName).catch(() => undefined);
      }
      await options.metadataRepository.save(previous);
      options.onEvent?.("offline_map_previous_version_retained", {
        regionId: options.region.id,
        version: previous.version,
      });
    } else {
      await options.metadataRepository.save(regionMetadata(options.region, "failed", targetFileName));
      await options.storage.remove(targetFileName).catch(() => undefined);
    }
    options.onEvent?.("offline_map_update_failed", {
      regionId: options.region.id,
      targetVersion: options.region.version,
      aborted: options.signal.aborted,
    });
    throw error;
  }
}
