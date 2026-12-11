import { NextResponse } from "next/server";
import { OfflineMapQueueFullError, offlineMapPackageRepository } from "@/infrastructure/persistence/sqlite-offline-map-package.repository";
import { createOfflineMapPackageRequestSchema } from "@/presentation/api/request-schemas";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return withApiRateLimit(request, "offline-map-create", async () => {
    try {
      const raw = await request.text();
      if (raw.length > 2_500_000) return NextResponse.json({ error: "Геометрия маршрута слишком большая." }, { status: 413 });
      const input = createOfflineMapPackageRequestSchema.parse(JSON.parse(raw) as unknown);
      const job = await offlineMapPackageRepository.create(input);
      console.info(JSON.stringify({ event: "offline_route_map_requested", packageId: job.packageId, routeId: job.routeId }));
      return NextResponse.json(job, { status: job.status === "queued" ? 202 : 200 });
    } catch (error) {
      if (error instanceof OfflineMapQueueFullError) {
        return NextResponse.json({ error: error.message, code: "OFFLINE_MAP_QUEUE_FULL", retryable: true }, {
          status: 503,
          headers: { "Retry-After": "60" },
        });
      }
      console.warn(JSON.stringify({ event: "offline_route_map_request_rejected", message: String(error) }));
      return NextResponse.json({ error: "Не удалось поставить карту в очередь. Проверьте маршрут и повторите попытку." }, { status: 400 });
    }
  });
}
