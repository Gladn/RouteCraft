"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { MapArchiveSource } from "@/application/ports/offline-map.port";
import {
  mapArchiveIdentityKey,
  offlineMapRegionCoversGeometry,
  resolveOfflineMapArchive,
  restoreOfflineMapCatalog,
} from "@/application/offline-maps/offline-map-catalog";
import { installOfflineMapTransactionally } from "@/application/offline-maps/install-offline-map";
import { reconcileOfflineMapStorage } from "@/application/offline-maps/reconcile-offline-map-storage";
import { protectedRoutePackageIds, selectRoutePackagesForCleanup } from "@/application/offline-maps/cleanup-route-map-packages";
import type { OfflineMapDownloadProgress, OfflineMapMetadata, OfflineMapRegion } from "@/domain/offline-map/types";
import { loadOfflineMapManifest } from "@/infrastructure/offline-maps/map-manifest";
import { defaultMapArchiveSource } from "@/infrastructure/offline-maps/pmtiles-archive-source";
import { opfsMapArchiveStorage } from "@/infrastructure/offline-maps/opfs-map-archive.storage";
import { checkStorageCapacity, requiredInstallationCapacityBytes } from "@/infrastructure/offline-maps/storage-capacity";
import { validatePmTilesArchive } from "@/infrastructure/offline-maps/pmtiles-validation";
import { offlineMapMetadataRepository } from "@/infrastructure/persistence/indexed-db-offline-map.repository";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { useConnectionStatus } from "@/presentation/connectivity/connection-provider";
import { activeTripRepository } from "@/infrastructure/persistence/indexed-db-trip.repository";
import { deleteOfflineRouteMapJob } from "./route-map-package-api";

export type ResolvedMapArchive = {
  source: MapArchiveSource | null;
  region: OfflineMapRegion | null;
  mode: "local" | "remote" | "none";
  availability: "local-ready" | "local-corrupted" | "local-missing" | "remote-ready" | "remote-unavailable" | "no-offline-coverage" | "none";
  fallbackReason?: "local-corrupted" | "local-missing";
  identity: import("@/domain/offline-map/types").MapArchiveIdentity;
};

type OfflineMapsContextValue = {
  regions: OfflineMapRegion[];
  metadata: OfflineMapMetadata[];
  progress: Record<string, OfflineMapDownloadProgress>;
  loading: boolean;
  findRegion: (geometry: readonly [number, number][], zoom?: number) => OfflineMapRegion | null;
  resolveArchive: (geometry: readonly [number, number][], preferredRegionId?: string, zoom?: number) => Promise<ResolvedMapArchive>;
  download: (region: OfflineMapRegion) => Promise<void>;
  cancelDownload: (regionId: string) => void;
  deleteMap: (region: OfflineMapRegion) => Promise<void>;
  identityKey: (archive: ResolvedMapArchive) => string;
};

const OfflineMapsContext = createContext<OfflineMapsContextValue | null>(null);

export function OfflineMapsProvider({ children }: { children: React.ReactNode }) {
  const connection = useConnectionStatus();
  const [regions, setRegions] = useState<OfflineMapRegion[]>([]);
  const [metadata, setMetadata] = useState<OfflineMapMetadata[]>([]);
  const [progress, setProgress] = useState<Record<string, OfflineMapDownloadProgress>>({});
  const [loading, setLoading] = useState(true);
  const controllers = useRef(new Map<string, AbortController>());
  const serverDeletionAttempts = useRef(new Set<string>());

  useEffect(() => {
    const controller = new AbortController();
    const activeControllers = controllers.current;
    let cancelled = false;
    void (async () => {
      if (opfsMapArchiveStorage.isSupported()) {
        await reconcileOfflineMapStorage({
          metadataRepository: offlineMapMetadataRepository,
          storage: opfsMapArchiveStorage,
        });
      }
      const catalog = await restoreOfflineMapCatalog({
        metadataRepository: offlineMapMetadataRepository,
        storage: opfsMapArchiveStorage,
        loadManifest: () => loadOfflineMapManifest(controller.signal),
        onEvent: trackClientEvent,
      });
      const [activeTrip, estimate] = await Promise.all([
        activeTripRepository.getActiveTrip().catch(() => null),
        navigator.storage.estimate().catch(() => ({ usage: 0, quota: undefined })),
      ]);
      const protectedIds = protectedRoutePackageIds(catalog.metadata, activeTrip);
      const removable = selectRoutePackagesForCleanup({
        metadata: catalog.metadata,
        protectedIds,
        storageUsageBytes: estimate.usage,
        storageQuotaBytes: estimate.quota,
      });
      for (const entry of removable) {
        await opfsMapArchiveStorage.remove(entry.fileName).catch(() => undefined);
        await offlineMapMetadataRepository.delete(entry.regionId).catch(() => undefined);
      }
      const removedIds = new Set(removable.map((entry) => entry.regionId));
      return {
        metadata: catalog.metadata.filter((entry) => !removedIds.has(entry.regionId)),
        regions: catalog.regions.filter((region) => !removedIds.has(region.id)),
      };
    })().then((catalog) => {
      if (cancelled) return;
      setRegions(catalog.regions);
      setMetadata(catalog.metadata);
    }).catch((error: unknown) => {
      console.warn(JSON.stringify({ event: "offline_map_restore_failed", message: String(error) }));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
      controller.abort();
      activeControllers.forEach((downloadController) => downloadController.abort());
    };
  }, []);

  const findRegion = useCallback((geometry: readonly [number, number][], zoom?: number) => (
    regions.find((region) => offlineMapRegionCoversGeometry(region, geometry, zoom)) ?? null
  ), [regions]);

  const resolveArchive = useCallback(async (geometry: readonly [number, number][], preferredRegionId?: string, zoom?: number): Promise<ResolvedMapArchive> => {
    const resolved = await resolveOfflineMapArchive({
      geometry,
      regions,
      metadata,
      storage: opfsMapArchiveStorage,
      archiveSource: defaultMapArchiveSource,
      metadataRepository: offlineMapMetadataRepository,
      online: connection.state !== "offline",
      preferredRegionId,
      zoom,
      onEvent: trackClientEvent,
    });
    if (resolved.availability === "local-corrupted") {
      setMetadata((current) => current.map((item) => item.regionId === resolved.region?.id
        ? { ...item, status: "corrupted" as const }
        : item));
    }
    if (resolved.mode === "remote" && resolved.region && metadata.some((item) => item.regionId === resolved.region?.id)) {
      const latest = await offlineMapMetadataRepository.get(resolved.region.id);
      if (latest?.status === "corrupted") {
        setMetadata((current) => current.map((item) => item.regionId === latest.regionId ? latest : item));
      }
    }
    const installed = resolved.mode === "local"
      ? metadata.find((item) => item.regionId === resolved.region?.id && item.status === "installed")
      : undefined;
    if (installed && (!installed.lastUsedAt || Date.now() - Date.parse(installed.lastUsedAt) > 300_000)) {
      const touched = { ...installed, lastUsedAt: new Date().toISOString() };
      await offlineMapMetadataRepository.save(touched);
      setMetadata((current) => current.map((item) => item.regionId === touched.regionId ? touched : item));
    }
    return resolved;
  }, [connection.state, metadata, regions]);

  const download = useCallback(async (region: OfflineMapRegion) => {
    if (!region.available) throw new Error("Пакет региона ещё не опубликован на сервере.");
    if (!opfsMapArchiveStorage.isSupported()) throw new Error("Этот браузер не поддерживает хранение больших офлайн-карт.");
    if (controllers.current.has(region.id)) return;
    const capacity = await checkStorageCapacity(requiredInstallationCapacityBytes(region.sizeBytes));
    if (!capacity.enough) {
      throw new Error("На устройстве недостаточно свободного места для этой карты.");
    }
    const controller = new AbortController();
    controllers.current.set(region.id, controller);
    trackClientEvent("offline_map_download_started", { regionId: region.id, sizeBytes: region.sizeBytes });
    try {
      const installed = await installOfflineMapTransactionally({
        region,
        metadataRepository: offlineMapMetadataRepository,
        storage: opfsMapArchiveStorage,
        validate: (fileName, targetRegion) => validatePmTilesArchive({
          storage: opfsMapArchiveStorage,
          fileName,
          region: targetRegion,
        }),
        signal: controller.signal,
        onProgress: (value) => setProgress((current) => ({ ...current, [region.id]: value })),
        onEvent: trackClientEvent,
      });
      setMetadata((current) => [installed, ...current.filter((item) => item.regionId !== region.id)]);
      trackClientEvent("offline_map_download_completed", { regionId: region.id, sizeBytes: installed.sizeBytes });
    } catch (error) {
      const retained = await offlineMapMetadataRepository.get(region.id);
      if (retained) setMetadata((current) => [retained, ...current.filter((item) => item.regionId !== region.id)]);
      trackClientEvent("offline_map_download_failed", { regionId: region.id, aborted: controller.signal.aborted });
      throw error;
    } finally {
      controllers.current.delete(region.id);
      setProgress((current) => { const next = { ...current }; delete next[region.id]; return next; });
    }
  }, []);

  const cancelDownload = useCallback((regionId: string) => controllers.current.get(regionId)?.abort(), []);
  const deleteMap = useCallback(async (region: OfflineMapRegion) => {
    controllers.current.get(region.id)?.abort();
    const installed = metadata.find((item) => item.regionId === region.id);
    await opfsMapArchiveStorage.remove(installed?.fileName ?? region.fileName);
    if (installed?.pendingInstallation) {
      await opfsMapArchiveStorage.remove(installed.pendingInstallation.partialFileName);
    }
    await offlineMapMetadataRepository.delete(region.id);
    setMetadata((current) => current.filter((item) => item.regionId !== region.id));
    const serverJobId = /^(map-[a-f0-9]{24})-s\d{3}$/.exec(region.id)?.[1];
    if (serverJobId && !serverDeletionAttempts.current.has(serverJobId)) {
      serverDeletionAttempts.current.add(serverJobId);
      await deleteOfflineRouteMapJob(serverJobId).catch((error: unknown) => {
        console.warn(JSON.stringify({ event: "offline_route_map_server_delete_failed", packageId: serverJobId, message: String(error) }));
      });
    }
    trackClientEvent("offline_map_deleted", { regionId: region.id });
  }, [metadata]);

  const value = useMemo(() => ({ regions, metadata, progress, loading, findRegion, resolveArchive, download, cancelDownload, deleteMap, identityKey: (archive: ResolvedMapArchive) => mapArchiveIdentityKey(archive.identity) }), [cancelDownload, deleteMap, download, findRegion, loading, metadata, progress, regions, resolveArchive]);
  return <OfflineMapsContext.Provider value={value}>{children}</OfflineMapsContext.Provider>;
}

export function useOfflineMaps(): OfflineMapsContextValue {
  const value = useContext(OfflineMapsContext);
  if (!value) throw new Error("useOfflineMaps requires OfflineMapsProvider");
  return value;
}
