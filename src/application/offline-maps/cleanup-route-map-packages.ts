import type { OfflineMapMetadata } from "@/domain/offline-map/types";

export function protectedRoutePackageIds(
  metadata: OfflineMapMetadata[],
  activeTrip: { id: string; currentStopId: string | null } | null,
): Set<string> {
  const protectedIds = new Set(metadata.filter((entry) => entry.status === "downloading" || entry.pendingInstallation || entry.active).map((entry) => entry.regionId));
  if (!activeTrip) return protectedIds;
  const routePackages = metadata
    .filter((entry) => entry.routeId === activeTrip.id)
    .sort((left, right) => (left.segmentIndex ?? 0) - (right.segmentIndex ?? 0));
  const currentIndex = routePackages.findIndex((entry) => entry.toStopId === activeTrip.currentStopId);
  if (currentIndex >= 0) {
    protectedIds.add(routePackages[currentIndex].regionId);
    if (routePackages[currentIndex + 1]) protectedIds.add(routePackages[currentIndex + 1].regionId);
  }
  return protectedIds;
}

export function selectRoutePackagesForCleanup(options: {
  metadata: OfflineMapMetadata[];
  protectedIds: Set<string>;
  now?: number;
  storageUsageBytes?: number;
  storageQuotaBytes?: number | null;
}): OfflineMapMetadata[] {
  const now = options.now ?? Date.now();
  const routePackages = options.metadata.filter((entry) => entry.routeId && !options.protectedIds.has(entry.regionId));
  const selected = new Map<string, OfflineMapMetadata>();
  routePackages.filter((entry) => {
    if (!entry.expiresAt) return false;
    const expiresAt = Date.parse(entry.expiresAt);
    return Number.isFinite(expiresAt) && expiresAt <= now;
  })
    .forEach((entry) => selected.set(entry.regionId, entry));

  const latestRevisionByRoute = new Map<string, { revision: string; updatedAt: number }>();
  routePackages.forEach((entry) => {
    const updatedAt = Date.parse(entry.updatedAt);
    const current = latestRevisionByRoute.get(entry.routeId!);
    if (!current || updatedAt > current.updatedAt) latestRevisionByRoute.set(entry.routeId!, { revision: entry.routeRevision ?? entry.version, updatedAt });
  });
  routePackages.forEach((entry) => {
    const latest = latestRevisionByRoute.get(entry.routeId!);
    if (latest && (entry.routeRevision ?? entry.version) !== latest.revision) selected.set(entry.regionId, entry);
  });

  const quota = options.storageQuotaBytes ?? null;
  let remainingUsage = options.storageUsageBytes ?? 0;
  if (quota && remainingUsage / quota >= .85) {
    for (const entry of [...routePackages].sort((left, right) => Date.parse(left.lastUsedAt ?? left.updatedAt) - Date.parse(right.lastUsedAt ?? right.updatedAt))) {
      if (remainingUsage / quota < .75) break;
      selected.set(entry.regionId, entry);
      remainingUsage = Math.max(0, remainingUsage - entry.sizeBytes);
    }
  }
  return [...selected.values()];
}
