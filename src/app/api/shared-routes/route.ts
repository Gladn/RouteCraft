import { NextResponse } from "next/server";
import { sharedRouteRepository } from "@/infrastructure/persistence/sqlite-shared-route.repository";
import { createApiErrorResponse } from "@/presentation/api/api-error-response";
import { createSharedRouteSchema } from "@/presentation/sharing/shared-route-schema";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return withApiRateLimit(request, "share", async () => {
    try {
      const raw = await request.text();
      if (raw.length > 64_000) return NextResponse.json({ error: "Маршрут слишком большой для публичной ссылки." }, { status: 413 });
      const input = createSharedRouteSchema.parse(JSON.parse(raw) as unknown);
      const created = await sharedRouteRepository.create({ ...input, createdAt: new Date().toISOString() });
      return NextResponse.json(created);
    } catch (error) {
      return createApiErrorResponse(error, "share-route");
    }
  });
}
