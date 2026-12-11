import type { OfflineMapProvider } from "@/application/ports/offline-map.port";
import type { OfflineMapRegion } from "@/domain/offline-map/types";

const ROUTE_MARGIN_DEGREES = 0.008;

export function geometryIsCovered(
  geometry: readonly [number, number][],
  region: OfflineMapRegion,
  margin = ROUTE_MARGIN_DEGREES,
): boolean {
  if (!geometry.length) return false;
  const [west, south, east, north] = region.bounds;
  return geometry.every(([lon, lat]) => (
    lon >= west + margin && lon <= east - margin && lat >= south + margin && lat <= north - margin
  ));
}

export class RegionMapProvider implements OfflineMapProvider {
  constructor(private readonly regions: OfflineMapRegion[]) {}
  async getRegions(): Promise<OfflineMapRegion[]> { return this.regions; }
  async findCoveringRegion(geometry: readonly [number, number][]): Promise<OfflineMapRegion | null> {
    return this.regions.find((region) => geometryIsCovered(geometry, region)) ?? null;
  }
}

export class RouteCorridorMapProvider implements OfflineMapProvider {
  async getRegions(): Promise<OfflineMapRegion[]> { return []; }
  async findCoveringRegion(): Promise<OfflineMapRegion | null> { return null; }
}
