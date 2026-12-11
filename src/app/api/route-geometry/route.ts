import { NextResponse } from "next/server";
import { serverContainer } from "@/infrastructure/composition/server-container";
import { createApiErrorResponse } from "@/presentation/api/api-error-response";
import { routeGeometryPointsSchema } from "@/presentation/api/request-schemas";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export async function POST(request: Request) {
  return withApiRateLimit(request, "routing", async () => {
    try {
      const points = routeGeometryPointsSchema.parse(await request.json());
      return NextResponse.json(await serverContainer.getRouteGeometry.execute(points));
    } catch (error) {
      return createApiErrorResponse(error, "route_geometry");
    }
  });
}
