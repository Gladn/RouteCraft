import type { DriverPosition } from "@/domain/trip/types";

export const LIVE_POSITION_MAX_AGE_MS = 30_000;

export type TripGeolocationStatus =
  | "idle"
  | "requesting"
  | "active"
  | "denied"
  | "unavailable"
  | "unsupported";

export function getInitialGeolocationStatus(supported: boolean): TripGeolocationStatus {
  return supported ? "requesting" : "unsupported";
}

export function classifyGeolocationError(code: number): TripGeolocationStatus {
  if (code === 1) return "denied";
  return "unavailable";
}

export function isLiveTripPosition(
  status: TripGeolocationStatus,
  position?: DriverPosition,
  now = Date.now(),
  maximumAgeMs = LIVE_POSITION_MAX_AGE_MS,
): boolean {
  if (status !== "active" || !position) return false;
  const recordedAt = Date.parse(position.recordedAt);
  return Number.isFinite(recordedAt) && now - recordedAt <= maximumAgeMs;
}

export function getGeolocationMessage(status: TripGeolocationStatus, hasLastPosition: boolean): string | null {
  if (status === "requesting") return "Подключаем GPS. Маршрут уже доступен и без него.";
  if (status === "denied") return "GPS запрещен — маршрут работает в ручном режиме.";
  if (status === "unsupported") return "GPS не поддерживается — маршрут работает в ручном режиме.";
  if (status === "unavailable" && hasLastPosition) return "GPS временно недоступен. Последняя позиция показана без активного ведения.";
  if (status === "unavailable") return "GPS недоступен — точки можно отмечать вручную.";
  return null;
}
