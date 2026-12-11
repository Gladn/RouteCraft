import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { RouteMode } from "@/domain/route/route.types";
import type { RouteFormPoint } from "../route-planner.types";

export async function shareRoute(points: RouteFormPoint[], result: RoutePlanningResult, routeMode: RouteMode): Promise<string> {
  const stops = result.optimized.orderedPointIndexes.flatMap((pointIndex, sequence) => {
    if (pointIndex === 0 && sequence > 0) return [];
    const point = points[pointIndex];
    if (!point?.coordinates) return [];
    return [{
      sequence,
      label: point.metadata?.name ?? (point.originalAddress && point.originalAddress !== point.displayName ? point.displayName : undefined),
      address: point.originalAddress ?? point.displayName,
      coordinates: point.coordinates,
    }];
  });
  const response = await fetch("/api/shared-routes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      routeMode,
      stops,
      durationSeconds: result.optimized.durationSeconds,
      distanceMeters: result.optimized.distanceMeters,
    }),
  });
  if (!response.ok) throw new Error("Не удалось создать публичную ссылку.");
  const body = await response.json() as { id?: string; expiresAt?: string };
  if (!body.id) throw new Error("Сервер не вернул идентификатор ссылки.");
  return `${window.location.origin}/r/${body.id}`;
}
