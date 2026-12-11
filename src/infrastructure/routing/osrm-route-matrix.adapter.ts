import { ExternalServiceError } from "@/application/errors/external-service.error";
import type { RouteMatrixPort } from "@/application/ports/routing.port";
import type { GeoPoint, RouteMatrix } from "@/domain/route/route.types";
import { OsrmClient } from "./osrm-client";

type TableResponse = {
  code: string;
  durations?: (number | null)[][];
  distances?: (number | null)[][];
};

export class OsrmRouteMatrixAdapter implements RouteMatrixPort {
  constructor(private readonly client: OsrmClient) {}

  async getMatrix(points: GeoPoint[]): Promise<RouteMatrix> {
    const coordinates = this.client.coordinates(points);
    const data = await this.client.getJson<TableResponse>(
      `/table/v1/driving/${coordinates}?annotations=duration,distance`,
    );
    if (data.code !== "Ok" || !data.durations || !data.distances) {
      throw new ExternalServiceError("OSRM matrix unavailable", "NO_ROUTE");
    }
    return data.durations.map((row, from) => row.map((durationSeconds, to) => ({
      durationSeconds,
      distanceMeters: data.distances?.[from]?.[to] ?? null,
    })));
  }
}
