import type { GeoPoint, RouteGeometryResult, RouteMatrix } from "@/domain/route/route.types";

export interface RouteMatrixPort {
  getMatrix(points: GeoPoint[]): Promise<RouteMatrix>;
}

export interface RouteGeometryPort {
  getRoute(orderedPoints: GeoPoint[]): Promise<RouteGeometryResult>;
}
