import { NextResponse } from "next/server";
import { sharedRouteRepository } from "@/infrastructure/persistence/sqlite-shared-route.repository";
import { sharedRouteIdSchema } from "@/presentation/sharing/shared-route-schema";

export const runtime = "nodejs";

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!sharedRouteIdSchema.safeParse(id).success) return NextResponse.json({ error: "Маршрут не найден." }, { status: 404 });
  const route = await sharedRouteRepository.getById(id);
  return route
    ? NextResponse.json(route)
    : NextResponse.json({ error: "Маршрут не найден или уже недоступен." }, { status: 404 });
}
