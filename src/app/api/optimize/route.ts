import { NextResponse } from "next/server";
import { serverContainer } from "@/infrastructure/composition/server-container";
import { createApiErrorResponse } from "@/presentation/api/api-error-response";
import { optimizeRouteRequestSchema } from "@/presentation/api/request-schemas";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export async function POST(request: Request) {
  return withApiRateLimit(request, "optimize", async () => {
    try {
      const input = optimizeRouteRequestSchema.parse(await request.json());
      const result = await serverContainer.optimizeRoute.execute(input);
      console.info({
        event: "route_optimized",
        pointCount: result.pointCount,
        routeMode: input.routeMode,
        optimizationMode: input.optimizationMode,
        algorithm: result.optimized.algorithm,
        calculationTimeMs: result.optimized.calculationTimeMs,
      });
      return NextResponse.json(result);
    } catch (error) {
      return createApiErrorResponse(error, "optimize");
    }
  });
}
