import { createMapFileResponse } from "@/infrastructure/map-files/map-file-response";
import { createRemotePmTilesProxyResponse } from "@/infrastructure/map-files/remote-pmtiles-proxy";
import { offlineMapPackageRepository } from "@/infrastructure/persistence/sqlite-offline-map-package.repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

async function serve(request: Request, context: Context): Promise<Response> {
  const { path } = await context.params;
  const local = await createMapFileResponse(request, path);
  if (path.length === 2 && path[0] === "routes" && local.status < 400) {
    const expiresAt = await offlineMapPackageRepository.touchPackageByFileName(path[1]).catch(() => null);
    if (expiresAt) local.headers.set("X-RouteCraft-Package-Expires-At", expiresAt);
  }
  const isGlobalFallback = path.length === 2 && path[0] === "global" && path[1] === "v4.pmtiles";
  if (!isGlobalFallback || local.status !== 404) return local;
  return createRemotePmTilesProxyResponse(request, request.method === "HEAD" ? "HEAD" : "GET");
}

export const GET = serve;
export const HEAD = serve;
