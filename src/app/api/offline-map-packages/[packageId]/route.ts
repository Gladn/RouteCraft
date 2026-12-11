import { NextResponse } from "next/server";
import { offlineMapPackageRepository } from "@/infrastructure/persistence/sqlite-offline-map-package.repository";
import { deleteServerRouteMapFiles } from "@/infrastructure/offline-maps/server-route-map-files";
import { withApiRateLimit } from "@/presentation/api/with-api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ packageId: string }> }): Promise<Response> {
  return withApiRateLimit(request, "offline-map-status", async () => {
    const { packageId } = await context.params;
    if (!/^map-[a-f0-9]{24}$/.test(packageId)) return NextResponse.json({ error: "Некорректный идентификатор пакета." }, { status: 400 });
    const job = await offlineMapPackageRepository.get(packageId);
    return job
      ? NextResponse.json(job, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json({ error: "Задача подготовки карты не найдена." }, { status: 404 });
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ packageId: string }> }): Promise<Response> {
  return withApiRateLimit(request, "offline-map-delete", async () => {
    const { packageId } = await context.params;
    if (!/^map-[a-f0-9]{24}$/.test(packageId)) return NextResponse.json({ error: "Некорректный идентификатор пакета." }, { status: 400 });
    const existing = await offlineMapPackageRepository.get(packageId);
    if (!existing) return NextResponse.json({ deleted: true, packageId }, { headers: { "Cache-Control": "no-store" } });
    if (["queued", "preparing", "validating"].includes(existing.status)) {
      const cancelled = await offlineMapPackageRepository.cancel(packageId);
      console.info(JSON.stringify({ event: "offline_route_map_cancelled", packageId, status: cancelled?.status }));
      return NextResponse.json(cancelled, { headers: { "Cache-Control": "no-store" } });
    }
    const removedFiles = await deleteServerRouteMapFiles(existing);
    await offlineMapPackageRepository.delete(packageId);
    console.info(JSON.stringify({ event: "offline_route_map_deleted", packageId, removedFiles }));
    return NextResponse.json({ deleted: true, packageId, removedFiles }, { headers: { "Cache-Control": "no-store" } });
  });
}
