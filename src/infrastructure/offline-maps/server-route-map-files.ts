import { rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { OfflineMapPackageJob } from "@/domain/offline-map/route-package";

export function serverRouteMapsPath(): string {
  const mapsPath = resolve(/* turbopackIgnore: true */
    process.env.ROUTECRAFT_MAPS_PATH
    ?? join(/* turbopackIgnore: true */ process.cwd(), "public", "maps"),
  );
  return join(mapsPath, "routes");
}

export async function deleteServerRouteMapFiles(
  job: OfflineMapPackageJob,
  routesPath = serverRouteMapsPath(),
): Promise<number> {
  let removed = 0;
  for (const entry of job.packages) {
    if (basename(entry.fileName) !== entry.fileName) continue;
    const finalPath = join(routesPath, entry.fileName);
    for (const path of [finalPath, `${finalPath}.partial`, `${finalPath}.partial.work`]) {
      await rm(path, { recursive: path.endsWith(".work"), force: true });
    }
    removed += 1;
  }
  return removed;
}
