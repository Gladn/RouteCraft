import { ExternalServiceError } from "@/application/errors/external-service.error";
import type { GeoPoint } from "@/domain/route/route.types";
import { fetchWithTimeout } from "@/infrastructure/http/fetch-with-timeout";
import { BoundedConcurrencyGate, BoundedQueueError } from "@/infrastructure/http/bounded-concurrency";

type OsrmClientConfig = {
  baseUrl: string;
  userAgent: string;
  timeoutMs: number;
  maxConcurrency?: number;
  maxQueue?: number;
  queueTimeoutMs?: number;
};

export class OsrmClient {
  private readonly baseUrl: string;
  private readonly concurrencyGate: BoundedConcurrencyGate;

  constructor(private readonly config: OsrmClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.concurrencyGate = new BoundedConcurrencyGate(
      config.maxConcurrency ?? 6,
      config.maxQueue ?? 20,
      config.queueTimeoutMs ?? 2_000,
    );
  }

  coordinates(points: GeoPoint[]): string {
    return points.map(({ lon, lat }) => `${lon},${lat}`).join(";");
  }

  async getJson<T>(path: string): Promise<T> {
    try {
      const response = await this.concurrencyGate.run(() => fetchWithTimeout(
          `${this.baseUrl}${path}`,
          {
            headers: { "User-Agent": this.config.userAgent },
            cache: "no-store",
          },
          this.config.timeoutMs,
        ));
      if (!response.ok) {
        throw new ExternalServiceError(
          `OSRM request failed: ${response.status}`,
          response.status === 400 ? "NO_ROUTE" : "UNAVAILABLE",
        );
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof ExternalServiceError) throw error;
      if (error instanceof BoundedQueueError) {
        throw new ExternalServiceError("OSRM is busy; retry later", "UNAVAILABLE");
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new ExternalServiceError("OSRM timeout", "TIMEOUT");
      }
      throw new ExternalServiceError("OSRM unavailable");
    }
  }
}
