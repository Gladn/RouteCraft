import type { RouteMatrix } from "./route.types";
import type { RouteStopOptions, TimeWindow } from "./stop.types";

export type RouteScheduleItem = {
  stopId: string;
  pointIndex: number;
  arrivalAt: string;
  serviceStartAt: string;
  departureAt: string;
  waitingSeconds: number;
  serviceDurationSeconds: number;
  timeWindow?: TimeWindow;
  timeWindowViolation: boolean;
  latenessSeconds: number;
};

export type RouteSchedule = {
  plannedStartAt: string;
  expectedFinishAt: string;
  totalDurationSeconds: number;
  totalWaitingSeconds: number;
  totalServiceSeconds: number;
  timeWindowViolations: number;
  totalLatenessSeconds: number;
  items: RouteScheduleItem[];
};

const CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isValidTimeWindow(window: TimeWindow): boolean {
  return CLOCK_PATTERN.test(window.start)
    && CLOCK_PATTERN.test(window.end)
    && window.start < window.end;
}

function dateParts(iso: string): { date: string; offset: string } | null {
  const match = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(iso);
  return match ? { date: match[1], offset: match[2] } : null;
}

function clockAtStartDate(plannedStartAt: string, clock: string): number | null {
  const parts = dateParts(plannedStartAt);
  if (!parts || !CLOCK_PATTERN.test(clock)) return null;
  const timestamp = Date.parse(`${parts.date}T${clock}:00${parts.offset}`);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function calculateRouteSchedule(
  matrix: RouteMatrix,
  orderedPointIndexes: readonly number[],
  stops: readonly RouteStopOptions[],
  plannedStartAt: string,
): RouteSchedule | null {
  const startedAt = Date.parse(plannedStartAt);
  if (!Number.isFinite(startedAt)) return null;
  const stopByPoint = new Map(stops.map((stop) => [stop.pointIndex, stop]));
  const items: RouteScheduleItem[] = [];
  let currentTime = startedAt;
  let totalWaitingSeconds = 0;
  let totalServiceSeconds = 0;
  let totalLatenessSeconds = 0;
  let timeWindowViolations = 0;

  for (let index = 0; index < orderedPointIndexes.length - 1; index += 1) {
    const from = orderedPointIndexes[index];
    const to = orderedPointIndexes[index + 1];
    const cell = matrix[from]?.[to];
    if (!cell || cell.durationSeconds === null) return null;
    currentTime += cell.durationSeconds * 1000;
    const stop = stopByPoint.get(to);
    if (!stop) continue;

    const arrivalAt = currentTime;
    const windowStart = stop.timeWindow ? clockAtStartDate(plannedStartAt, stop.timeWindow.start) : null;
    const windowEnd = stop.timeWindow ? clockAtStartDate(plannedStartAt, stop.timeWindow.end) : null;
    const serviceStartAt = windowStart !== null ? Math.max(arrivalAt, windowStart) : arrivalAt;
    const waitingSeconds = Math.max(0, Math.round((serviceStartAt - arrivalAt) / 1000));
    const latenessSeconds = windowEnd !== null ? Math.max(0, Math.round((arrivalAt - windowEnd) / 1000)) : 0;
    const serviceDurationSeconds = Math.max(0, Math.round((stop.serviceDurationMinutes ?? 0) * 60));
    const departureAt = serviceStartAt + serviceDurationSeconds * 1000;
    currentTime = departureAt;
    totalWaitingSeconds += waitingSeconds;
    totalServiceSeconds += serviceDurationSeconds;
    totalLatenessSeconds += latenessSeconds;
    if (latenessSeconds > 0) timeWindowViolations += 1;

    items.push({
      stopId: stop.id,
      pointIndex: stop.pointIndex,
      arrivalAt: new Date(arrivalAt).toISOString(),
      serviceStartAt: new Date(serviceStartAt).toISOString(),
      departureAt: new Date(departureAt).toISOString(),
      waitingSeconds,
      serviceDurationSeconds,
      timeWindow: stop.timeWindow,
      timeWindowViolation: latenessSeconds > 0,
      latenessSeconds,
    });
  }

  return {
    plannedStartAt: new Date(startedAt).toISOString(),
    expectedFinishAt: new Date(currentTime).toISOString(),
    totalDurationSeconds: Math.max(0, Math.round((currentTime - startedAt) / 1000)),
    totalWaitingSeconds,
    totalServiceSeconds,
    timeWindowViolations,
    totalLatenessSeconds,
    items,
  };
}
