import type { RouteMatrixPort } from "@/application/ports/routing.port";
import type { GeoPoint, RouteMatrix } from "@/domain/route/route.types";
import { MemoryCache } from "@/infrastructure/cache/memory-cache";

export class CachedRouteMatrixAdapter implements RouteMatrixPort {
  private readonly cache: MemoryCache<RouteMatrix>;

  constructor(private readonly delegate: RouteMatrixPort, ttlMs = 5 * 60 * 1000) {
    this.cache = new MemoryCache<RouteMatrix>(ttlMs, 50);
  }

  async getMatrix(points: GeoPoint[]): Promise<RouteMatrix> {
    const key = points.map(({ lat, lon }) => `${lat.toFixed(6)},${lon.toFixed(6)}`).join(";");
    const cached = this.cache.get(key);
    if (cached) return cached;
    const matrix = await this.delegate.getMatrix(points);
    this.cache.set(key, matrix);
    return matrix;
  }
}
