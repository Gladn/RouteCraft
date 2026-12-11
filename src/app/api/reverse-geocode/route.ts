import { NextRequest, NextResponse } from "next/server";
import { serverContainer } from "@/infrastructure/composition/server-container";
import { createApiErrorResponse } from "@/presentation/api/api-error-response";
import { geoPointSchema } from "@/presentation/api/request-schemas";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export async function GET(request: NextRequest) {
  return withApiRateLimit(request, "geocode", async () => {
    try {
      const point = geoPointSchema.parse({
        lat: Number(request.nextUrl.searchParams.get("lat")),
        lon: Number(request.nextUrl.searchParams.get("lon")),
      });
      const result = await serverContainer.reverseGeocode.execute(point);
      return NextResponse.json(result);
    } catch (error) {
      return createApiErrorResponse(error, "reverse_geocode");
    }
  });
}
