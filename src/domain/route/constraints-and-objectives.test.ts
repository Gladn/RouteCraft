import { describe, expect, it } from "vitest";
import { buildConstraintCompliantPath, routeSatisfiesConstraints, validateRouteConstraints } from "./constraints";
import { optimizeForObjective } from "./optimization/objective-optimizer";
import type { RouteObjective } from "./optimization/types";
import type { RoutePlanningConstraints } from "./stop.types";
import type { RouteMatrix } from "./route.types";

const cell = (durationSeconds: number, distanceMeters: number) => ({ durationSeconds, distanceMeters });
const matrix: RouteMatrix = [
  [cell(0, 0), cell(10, 100), cell(5, 500)],
  [cell(10, 100), cell(0, 0), cell(10, 100)],
  [cell(5, 500), cell(5, 500), cell(0, 0)],
];
const baseStops = [
  { id: "a", pointIndex: 1, orderConstraint: "none" as const },
  { id: "b", pointIndex: 2, orderConstraint: "none" as const },
];

describe("route constraints", () => {
  it("enforces first, last and fixed position", () => {
    const constraints: RoutePlanningConstraints = {
      stops: [
        { id: "a", pointIndex: 1, orderConstraint: "first" },
        { id: "b", pointIndex: 2, orderConstraint: "fixed-position", fixedPosition: 2 },
      ],
      precedence: [],
    };
    expect(buildConstraintCompliantPath([0, 2, 1], constraints, "free-finish")).toEqual([0, 1, 2]);
    expect(routeSatisfiesConstraints([0, 1, 2], constraints)).toBe(true);
  });

  it("detects conflicting constraints and precedence cycles", () => {
    const validation = validateRouteConstraints({
      stops: [
        { id: "a", pointIndex: 1, orderConstraint: "first" },
        { id: "b", pointIndex: 2, orderConstraint: "first" },
      ],
      precedence: [
        { beforeStopId: "a", afterStopId: "b" },
        { beforeStopId: "b", afterStopId: "a" },
      ],
    }, 2, "free-finish");
    expect(validation.valid).toBe(false);
    expect(validation.errors.join(" ")).toMatch(/Только одна|цикл/);
  });

  it("respects A before B", () => {
    const constraints = { stops: baseStops, precedence: [{ beforeStopId: "a", afterStopId: "b" }] };
    expect(buildConstraintCompliantPath([0, 2, 1], constraints, "free-finish")).toEqual([0, 1, 2]);
  });

  it("finds a valid route when A must precede C and C is fixed at position 3", () => {
    const constraints: RoutePlanningConstraints = {
      stops: [
        { id: "a", pointIndex: 1, orderConstraint: "none" },
        { id: "b", pointIndex: 2, orderConstraint: "none" },
        { id: "c", pointIndex: 3, orderConstraint: "fixed-position", fixedPosition: 3 },
      ],
      precedence: [{ beforeStopId: "a", afterStopId: "c" }],
    };
    expect(buildConstraintCompliantPath([0, 2, 3, 1], constraints, "free-finish")).toEqual([0, 2, 1, 3]);
  });

  it("rejects a fixed position that conflicts with fixed finish", () => {
    const validation = validateRouteConstraints({
      stops: [
        { id: "a", pointIndex: 1, orderConstraint: "fixed-position", fixedPosition: 3 },
        { id: "b", pointIndex: 2, orderConstraint: "none" },
        { id: "finish", pointIndex: 3, orderConstraint: "none" },
      ],
      precedence: [],
    }, 3, "fixed-finish");
    expect(validation.valid).toBe(false);
    expect(validation.errors.join(" ")).toContain("зарезервирована фиксированным финишем");
  });
});

describe("route objectives", () => {
  const optimize = (objective: RouteObjective, constraints: RoutePlanningConstraints = { stops: baseStops, precedence: [] }) => optimizeForObjective(
    matrix,
    "free-finish",
    "max",
    "brute-force",
    0,
    { objective, constraints },
  );

  it("separates fastest from shortest", () => {
    expect(optimize("fastest").orderedPointIndexes).toEqual([0, 2, 1]);
    expect(optimize("shortest").orderedPointIndexes).toEqual([0, 1, 2]);
  });

  it("uses documented balanced normalization", () => {
    expect(optimize("balanced").orderedPointIndexes).toEqual([0, 1, 2]);
  });

  it("never ignores hard constraints for a faster route", () => {
    const constrained = optimize("fastest", {
      stops: baseStops,
      precedence: [{ beforeStopId: "a", afterStopId: "b" }],
    });
    expect(constrained.orderedPointIndexes).toEqual([0, 1, 2]);
  });

  it("moves a high-priority stop earlier when admissible routes are close", () => {
    const closeMatrix: RouteMatrix = [
      [cell(0, 0), cell(100, 1_000), cell(90, 900)],
      [cell(100, 1_000), cell(0, 0), cell(100, 1_000)],
      [cell(90, 900), cell(90, 900), cell(0, 0)],
    ];
    const result = optimizeForObjective(
      closeMatrix,
      "free-finish",
      "max",
      "brute-force",
      0,
      {
        objective: "fastest",
        constraints: {
          stops: [
            { ...baseStops[0], priority: "high" },
            { ...baseStops[1], priority: "normal" },
          ],
          precedence: [],
        },
      },
    );
    expect(result.orderedPointIndexes).toEqual([0, 1, 2]);
  });

  it("does not let high priority violate a hard precedence constraint", () => {
    const result = optimize("fastest", {
      stops: [
        { ...baseStops[0], priority: "normal" },
        { ...baseStops[1], priority: "high" },
      ],
      precedence: [{ beforeStopId: "a", afterStopId: "b" }],
    });
    expect(result.orderedPointIndexes).toEqual([0, 1, 2]);
  });

  it("keeps high priority soft when visiting it first would make the route much worse", () => {
    const farMatrix: RouteMatrix = [
      [cell(0, 0), cell(400, 4_000), cell(60, 600)],
      [cell(400, 4_000), cell(0, 0), cell(400, 4_000)],
      [cell(60, 600), cell(60, 600), cell(0, 0)],
    ];
    const result = optimizeForObjective(
      farMatrix,
      "free-finish",
      "max",
      "brute-force",
      0,
      {
        objective: "fastest",
        constraints: {
          stops: [
            { ...baseStops[0], priority: "high" },
            { ...baseStops[1], priority: "normal" },
          ],
          precedence: [],
        },
      },
    );
    expect(result.orderedPointIndexes).toEqual([0, 2, 1]);
  });

  it("does not create a time-window violation to visit a high-priority stop first", () => {
    const windowMatrix: RouteMatrix = [
      [cell(0, 0), cell(60, 100), cell(60, 100)],
      [cell(60, 100), cell(0, 0), cell(60, 100)],
      [cell(600, 1_000), cell(600, 1_000), cell(0, 0)],
    ];
    const result = optimizeForObjective(
      windowMatrix,
      "free-finish",
      "max",
      "brute-force",
      0,
      {
        objective: "fastest",
        plannedStartAt: "2026-07-14T09:00:00.000Z",
        constraints: {
          stops: [
            { ...baseStops[0], priority: "high" },
            { ...baseStops[1], priority: "normal", timeWindow: { start: "09:00", end: "09:01" } },
          ],
          precedence: [],
        },
      },
    );
    expect(result.orderedPointIndexes).toEqual([0, 2, 1]);
  });
});
