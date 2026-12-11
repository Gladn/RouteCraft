import { ExternalServiceError } from "@/application/errors/external-service.error";
import type { RouteGeometryPort } from "@/application/ports/routing.port";
import type {
  GeoPoint,
  RouteGeometryResult,
} from "@/domain/route/route.types";
import { OsrmClient } from "./osrm-client";
import { mapOsrmNavigationStep } from "./osrm-navigation-step.mapper";
import type { OsrmRouteResponseDto } from "./osrm-route.dto";

export class OsrmRouteGeometryAdapter implements RouteGeometryPort {
  constructor(private readonly client: OsrmClient) {}

  async getRoute(orderedPoints: GeoPoint[]): Promise<RouteGeometryResult> {
    const chunks: GeoPoint[][] = [];
    for (let start = 0; start < orderedPoints.length - 1; start += 99) {
      chunks.push(orderedPoints.slice(start, Math.min(start + 100, orderedPoints.length)));
    }
    if (chunks.length <= 1) return this.getRouteChunk(orderedPoints);

    const routes = await Promise.all(chunks.map((chunk) => this.getRouteChunk(chunk)));
    return routes.reduce<RouteGeometryResult>((combined, route, index) => ({
      coordinates: [
        ...combined.coordinates,
        ...(index === 0 ? route.coordinates : route.coordinates.slice(1)),
      ],
      durationSeconds: combined.durationSeconds + route.durationSeconds,
      distanceMeters: combined.distanceMeters + route.distanceMeters,
      navigationSteps: [
        ...(combined.navigationSteps ?? []),
        ...(route.navigationSteps ?? []),
      ],
    }), { coordinates: [], durationSeconds: 0, distanceMeters: 0, navigationSteps: [] });
  }

  private async getRouteChunk(orderedPoints: GeoPoint[]): Promise<RouteGeometryResult> {
    const coordinates = this.client.coordinates(orderedPoints);
    const data = await this.client.getJson<OsrmRouteResponseDto>(
      `/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=true`,
    );
    const route = data.routes?.[0];
    if (data.code !== "Ok" || !route) {
      throw new ExternalServiceError("OSRM route unavailable", "NO_ROUTE");
    }
    return {
      coordinates: route.geometry.coordinates,
      durationSeconds: route.duration,
      distanceMeters: route.distance,
      navigationSteps: route.legs.flatMap((leg, legIndex) => (
        leg.steps.map((step, stepIndex) => mapOsrmNavigationStep(
          step,
          `osrm-${legIndex}-${stepIndex}-${step.maneuver.location.join(":")}`,
        ))
      )),
    };
  }
}
