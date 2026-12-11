import type {
  OfflineMapInstallationState,
  OfflineMapMetadata,
  OfflineMapRegion,
} from "@/domain/offline-map/types";

export function getOfflineMapInstallationState(
  region: OfflineMapRegion,
  metadata: OfflineMapMetadata | undefined,
  downloading: boolean,
): OfflineMapInstallationState {
  if (downloading || metadata?.pendingInstallation) return "downloading";
  if (!metadata) return "not-installed";
  if (metadata.status === "corrupted") return "corrupted";
  if (metadata.status === "failed") return "failed";
  if (metadata.status !== "installed") return "not-installed";
  return metadata.version === region.version && metadata.fileName === region.fileName
    ? "installed-current"
    : "installed-update-available";
}
