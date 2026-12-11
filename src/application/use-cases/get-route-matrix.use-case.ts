import type { GeoPoint, RouteMatrix } from "@/domain/route/route.types";
import type { RouteMatrixPort } from "../ports/routing.port";

export class GetRouteMatrixUseCase {
  constructor(private readonly routeMatrix: RouteMatrixPort) {}

  execute(points: GeoPoint[]): Promise<RouteMatrix> {
    return this.routeMatrix.getMatrix(points);
  }
}
