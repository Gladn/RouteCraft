import { describe, expect, it } from "vitest";
import type { RouteMatrix } from "./route.types";
import { calculateRouteSchedule } from "./schedule";

const cell = (durationSeconds: number, distanceMeters = durationSeconds) => ({ durationSeconds, distanceMeters });
const matrix: RouteMatrix = [
  [cell(0), cell(600), cell(900)],
  [cell(600), cell(0), cell(600)],
  [cell(900), cell(600), cell(0)],
];

describe("route schedule", () => {
  it("accounts for planned start, waiting and service duration", () => {
    const schedule = calculateRouteSchedule(matrix, [0, 1, 2], [
      { id: "a", pointIndex: 1, timeWindow: { start: "09:30", end: "10:00" }, serviceDurationMinutes: 10 },
      { id: "b", pointIndex: 2, serviceDurationMinutes: 15 },
    ], "2026-07-14T09:00:00+05:00");
    expect(schedule?.items[0]).toMatchObject({ waitingSeconds: 1_200, serviceDurationSeconds: 600 });
    expect(schedule?.items[1].arrivalAt).toBe("2026-07-14T04:50:00.000Z");
    expect(schedule?.totalServiceSeconds).toBe(1_500);
    expect(schedule?.expectedFinishAt).toBe("2026-07-14T05:05:00.000Z");
  });

  it("marks lateness violations instead of hiding them", () => {
    const schedule = calculateRouteSchedule(matrix, [0, 1, 2], [
      { id: "a", pointIndex: 1, serviceDurationMinutes: 0 },
      { id: "b", pointIndex: 2, timeWindow: { start: "09:00", end: "09:15" }, serviceDurationMinutes: 0 },
    ], "2026-07-14T09:00:00+05:00");
    expect(schedule?.items[1]).toMatchObject({ timeWindowViolation: true, latenessSeconds: 300 });
    expect(schedule?.timeWindowViolations).toBe(1);
  });

  it("calculates multiple sequential stops", () => {
    const schedule = calculateRouteSchedule(matrix, [0, 2, 1], [
      { id: "a", pointIndex: 1, serviceDurationMinutes: 0 },
      { id: "b", pointIndex: 2, serviceDurationMinutes: 0 },
    ], "2026-07-14T09:00:00+05:00");
    expect(schedule?.items.map((item) => item.pointIndex)).toEqual([2, 1]);
    expect(schedule?.totalDurationSeconds).toBe(1_500);
  });
});
