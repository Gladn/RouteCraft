import type { MapBounds, OfflineRouteSegmentCoverage } from "./types";

export const OFFLINE_ROUTE_DETAIL_MAX_ZOOM = 18;

export type OfflineMapPackageStatus = "queued" | "preparing" | "validating" | "ready" | "partial" | "failed" | "expired" | "cancelled";
export type OfflineRouteSegmentStatus = OfflineMapPackageStatus | "downloading" | "installed";

export interface OfflineRouteMapOptions {
  corridorMeters: number;
  stopRadiusMeters: number;
  stopDetailRadiusMeters: number;
  overviewCorridorMeters: number;
  overviewMinZoom: number;
  overviewMaxZoom: number;
  corridorMaxZoom: number;
  stopDetailMinZoom: number;
  stopMaxZoom: number;
  maximumPackageSizeBytes: number;
  maximumJobSizeBytes: number;
}

export interface CreateOfflineMapPackageRequest {
  routeId: string;
  routeRevision: string;
  geometry: { type: "LineString"; coordinates: [number, number][] };
  stops: Array<{ id: string; coordinates: { lat: number; lon: number } }>;
}

export interface OfflineRouteSegmentPackage {
  packageId: string;
  routeId: string;
  routeRevision: string;
  segmentIndex: number;
  legId?: string;
  fromStopId: string;
  toStopId: string;
  fileName: string;
  url?: string;
  sizeBytes: number;
  checksum?: string;
  bounds: MapBounds;
  minZoom: number;
  maxZoom: number;
  coverage?: OfflineRouteSegmentCoverage;
  status: OfflineRouteSegmentStatus;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt?: string;
};

export interface OfflineMapPackageJob {
  packageId: string;
  routeId: string;
  routeRevision: string;
  status: OfflineMapPackageStatus;
  stage?: "queued" | "preparing-route" | "validating-map" | "ready" | "partial" | "cancelled";
  error?: string;
  packages: OfflineRouteSegmentPackage[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export function readyOfflineRouteSegments(
  packages: readonly OfflineRouteSegmentPackage[],
): OfflineRouteSegmentPackage[] {
  return packages.filter((segment) => segment.status === "ready");
}
