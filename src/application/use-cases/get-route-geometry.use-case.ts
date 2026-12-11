import type { GeoPoint, RouteGeometryResult } from "@/domain/route/route.types";
import type { RouteGeometryPort } from "../ports/routing.port";

export class GetRouteGeometryUseCase {
  constructor(private readonly routeGeometry: RouteGeometryPort) {}

  execute(points: GeoPoint[]): Promise<RouteGeometryResult> {
    return this.routeGeometry.getRoute(points);
  }
}
