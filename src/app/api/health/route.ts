import { NextResponse } from "next/server";
import { statfs } from "node:fs/promises";
import { join, resolve } from "node:path";
import routeMapConfig from "../../../../config/offline-route-maps.json";
import { serverEnv } from "@/infrastructure/config/server-env";
import { offlineMapPackageRepository } from "@/infrastructure/persistence/sqlite-offline-map-package.repository";
import {
  probeProvider,
  providerAvailable,
  type ProviderHealthStatus,
} from "@/infrastructure/connectivity/provider-health";

export const dynamic = "force-dynamic";

type DependencySnapshot = {
  checkedAt: number;
  dependencies: { routing: boolean; geocoding: boolean };
  providers: Record<"osrm" | "arcgis" | "nominatim", ProviderHealthStatus>;
};

let lastDependencyCheck: DependencySnapshot | null = null;
const DEPENDENCY_CACHE_MS = 20_000;
const trimSlash = (value: string) => value.replace(/\/$/, "");

async function checkDependencies(): Promise<DependencySnapshot> {
  const now = Date.now();
  if (lastDependencyCheck && now - lastDependencyCheck.checkedAt < DEPENDENCY_CACHE_MS) {
    return lastDependencyCheck;
  }
  const headers = { "User-Agent": serverEnv.userAgent, Accept: "application/json" };
  const [osrm, arcgis, nominatim] = await Promise.all([
    probeProvider({
      url: `${trimSlash(serverEnv.osrmBaseUrl)}/route/v1/driving/76.945,43.238;76.946,43.239?overview=false&steps=false`,
      headers,
    }),
    probeProvider({ url: `${trimSlash(serverEnv.arcgisGeocodingBaseUrl)}?f=json`, headers }),
    probeProvider({ url: `${trimSlash(serverEnv.nominatimBaseUrl)}/status.php?format=json`, headers }),
  ]);
  lastDependencyCheck = {
    checkedAt: now,
    dependencies: {
      routing: providerAvailable(osrm),
      geocoding: providerAvailable(arcgis) || providerAvailable(nominatim),
    },
    providers: { osrm, arcgis, nominatim },
  };
  return lastDependencyCheck;
}

export async function GET(request: Request) {
  const deep = new URL(request.url).searchParams.get("deep") === "1";
  const snapshot = deep ? await checkDependencies() : null;
  const degraded = snapshot && Object.values(snapshot.dependencies).some((available) => !available);
  const catalog = offlineMapPackageRepository.getStorageMetrics();
  const mapsPath = resolve(/* turbopackIgnore: true */
    process.env.ROUTECRAFT_MAPS_PATH
    ?? join(/* turbopackIgnore: true */ process.cwd(), "public", "maps"),
  );
  const filesystem = await statfs(mapsPath, { bigint: true }).then((stats) => ({
    totalBytes: Number(stats.blocks * stats.bsize),
    freeBytes: Number(stats.bavail * stats.bsize),
  })).catch(() => null);
  return NextResponse.json({
    status: degraded ? "degraded" : "ok",
    service: "routecraft",
    timestamp: new Date().toISOString(),
    dependencies: snapshot?.dependencies,
    providers: snapshot?.providers,
    routeMapStorage: {
      ...catalog,
      maximumCatalogSizeBytes: routeMapConfig.maximumCatalogSizeBytes,
      maximumCatalogPackageCount: routeMapConfig.maximumCatalogPackageCount,
      jobTtlDays: routeMapConfig.jobTtlDays,
      terminalJobRetentionDays: routeMapConfig.terminalJobRetentionDays,
      packageTtlDays: routeMapConfig.packageTtlDays,
      catalogUtilization: catalog.catalogBytes / routeMapConfig.maximumCatalogSizeBytes,
      filesystem,
    },
  });
}
