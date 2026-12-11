import type { RouteCameraMode } from "@/domain/trip/types";
import type { RouteCraftMapMode } from "./maplibre-style";

export type PlannerCameraOrientation = { pitch: number; bearing: number };

function radians(value: number): number {
  return value * Math.PI / 180;
}

export function routeBearingDegrees(coordinates: readonly [number, number][]): number {
  const start = coordinates[0];
  const end = coordinates.find(([lon, lat]) => start && (Math.abs(lon - start[0]) > 1e-7 || Math.abs(lat - start[1]) > 1e-7));
  if (!start || !end) return 0;
  const lonDelta = radians(end[0] - start[0]);
  const startLat = radians(start[1]);
  const endLat = radians(end[1]);
  const y = Math.sin(lonDelta) * Math.cos(endLat);
  const x = Math.cos(startLat) * Math.sin(endLat) - Math.sin(startLat) * Math.cos(endLat) * Math.cos(lonDelta);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export function plannerCameraOrientation(
  mapMode: RouteCraftMapMode,
  cameraMode: Exclude<RouteCameraMode, "follow-gps">,
  coordinates: readonly [number, number][],
): PlannerCameraOrientation {
  if (mapMode !== "driver" || cameraMode === "stop-detail") return { pitch: 0, bearing: 0 };
  return { pitch: 42, bearing: cameraMode === "next-leg" ? routeBearingDegrees(coordinates) : 0 };
}
