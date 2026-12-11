export type MapBounds = [west: number, south: number, east: number, north: number];

export type OfflineMapZoomCoverage = {
  bounds: MapBounds;
  zones?: MapBounds[];
  minZoom: number;
  maxZoom: number;
};

export type OfflineRouteSegmentCoverage = {
  overview?: OfflineMapZoomCoverage;
  corridor: OfflineMapZoomCoverage;
  stops: OfflineMapZoomCoverage;
  stopDetail: OfflineMapZoomCoverage;
};

export type OfflineMapRegion = {
  id: string;
  country: string;
  name: string;
  version: string;
  url: string;
  fileName: string;
  sizeBytes: number;
  sha256?: string;
  bounds: MapBounds;
  minZoom: number;
  maxZoom: number;
  available: boolean;
  routeId?: string;
  routeRevision?: string;
  segmentIndex?: number;
  legId?: string;
  fromStopId?: string;
  toStopId?: string;
  coverage?: OfflineRouteSegmentCoverage;
  expiresAt?: string;
};

export type OfflineMapManifest = { version: 1; generatedAt?: string; regions: OfflineMapRegion[] };

export type OfflineMapMetadata = {
  regionId: string;
  regionName?: string;
  country?: string;
  version: string;
  fileName: string;
  sizeBytes: number;
  sha256?: string;
  installedAt?: string;
  updatedAt: string;
  status: "downloading" | "installed" | "failed" | "corrupted";
  bounds: MapBounds;
  minZoom?: number;
  maxZoom?: number;
  url?: string;
  available?: boolean;
  downloadedBytes?: number;
  lastUsedAt?: string;
  revision?: number;
  pendingInstallation?: {
    version: string;
    fileName: string;
    partialFileName: string;
    sizeBytes: number;
    sha256?: string;
    url: string;
    startedAt: string;
  };
  routeId?: string;
  routeRevision?: string;
  segmentIndex?: number;
  legId?: string;
  fromStopId?: string;
  toStopId?: string;
  coverage?: OfflineRouteSegmentCoverage;
  expiresAt?: string;
  active?: boolean;
};

export type OfflineMapInstallationState =
  | "not-installed"
  | "installed-current"
  | "installed-update-available"
  | "downloading"
  | "failed"
  | "corrupted";

export type MapArchiveIdentity = {
  mode: "local" | "remote" | "none";
  regionId?: string;
  version?: string;
  fileName?: string;
  sourceKey?: string;
  url?: string;
  revision?: number;
};

export type OfflineMapDownloadProgress = {
  regionId: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
};
