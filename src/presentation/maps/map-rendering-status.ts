import type { ResolvedMapArchive } from "@/presentation/offline-maps/offline-maps-provider";

export type MapRenderingStatus =
  | "initializing"
  | "local-ready"
  | "remote-ready"
  | "local-loading"
  | "remote-loading"
  | "local-corrupted"
  | "source-unavailable"
  | "style-error"
  | "no-offline-coverage";

export function resolveMapRenderingStatus(
  archive: ResolvedMapArchive | null,
  sourceReady: boolean,
  failure?: "source-unavailable" | "style-error" | null,
): MapRenderingStatus {
  if (failure) return failure;
  if (!archive) return "initializing";
  if (archive.mode === "local") return sourceReady ? "local-ready" : "local-loading";
  if (archive.mode === "remote") return sourceReady ? "remote-ready" : "remote-loading";
  if (archive.availability === "local-corrupted") return "local-corrupted";
  if (archive.availability === "no-offline-coverage" || archive.availability === "none") return "no-offline-coverage";
  return "source-unavailable";
}
