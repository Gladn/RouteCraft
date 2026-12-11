import { NextRequest, NextResponse } from "next/server";
import { serverContainer } from "@/infrastructure/composition/server-container";
import { createApiErrorResponse } from "@/presentation/api/api-error-response";
import { addressQuerySchema } from "@/presentation/api/request-schemas";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export async function GET(request: NextRequest) {
  return withApiRateLimit(request, "geocode", async () => {
    try {
      const query = addressQuerySchema.parse(request.nextUrl.searchParams.get("q") ?? "");
      const results = await serverContainer.searchAddresses.execute(query);
      console.info({ event: "geocode_search", resultCount: results.length });
      return NextResponse.json(results);
    } catch (error) {
      return createApiErrorResponse(error, "geocode");
    }
  });
}
