import { describe, expect, it } from "vitest";
import type { GeoPoint, RouteMatrix, RouteMode } from "../../route.types";
import { buildCoordinateMatrix } from "../fast/build-coordinate-matrix";
import { haversineDistanceMeters } from "../fast/haversine";
import { calculateRouteTotals } from "../route-paths";
import { multiStartNearestNeighbor } from "./multi-start-nearest-neighbor";
import { nearestNeighbor } from "./nearest-neighbor";
import { twoOpt } from "./two-opt";

const matrix = (values: number[][]): RouteMatrix => values.map((row) => row.map((value) => ({
  durationSeconds: value,
  distanceMeters: value,
})));

describe("coordinate and heuristic optimization", () => {
  it("считает Haversine distance", () => {
    expect(haversineDistanceMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }))
      .toBeCloseTo(111_195, -2);
  });

  it("строит симметричную координатную матрицу", () => {
    const result = buildCoordinateMatrix([{ lat: 43, lon: 76 }, { lat: 44, lon: 77 }]);
    expect(result[0][1].distanceMeters).toBeCloseTo(result[1][0].distanceMeters ?? 0, 8);
  });

  it("nearest neighbor выбирает ближайшую следующую точку", () => {
    const result = nearestNeighbor(matrix([[0, 1, 5], [1, 0, 1], [5, 1, 0]]), "free-finish");
    expect(result?.orderedPointIndexes).toEqual([0, 1, 2]);
  });

  it("multi-start выбирает лучший стартовый вариант", () => {
    const result = multiStartNearestNeighbor(matrix([
      [0, 2, 1, 9], [2, 0, 9, 1], [1, 1, 0, 9], [9, 1, 1, 0],
    ]), "free-finish");
    expect(result.durationSeconds).toBeLessThanOrEqual(3);
  });

  it("2-opt улучшает направленный маршрут и не мутирует вход", () => {
    const directed = matrix([
      [0, 5, 1, 9], [9, 0, 5, 1], [9, 1, 0, 5], [9, 9, 9, 0],
    ]);
    const original = [0, 1, 2, 3];
    const result = twoOpt(directed, original, "free-finish");
    expect(original).toEqual([0, 1, 2, 3]);
    expect(result?.orderedPointIndexes).toEqual([0, 2, 1, 3]);
    expect(result?.durationSeconds).toBe(3);
  });

  it("2-opt никогда не ухудшает маршрут", () => {
    const source = matrix([[0, 1, 9], [9, 0, 1], [9, 9, 0]]);
    const originalTotals = calculateRouteTotals(source, [0, 1, 2]);
    const result = twoOpt(source, [0, 1, 2], "free-finish");
    expect(result?.durationSeconds).toBeLessThanOrEqual(originalTotals?.durationSeconds ?? Infinity);
  });

  it.each([
    ["free-finish", [0, 1, 2, 3]],
    ["fixed-finish", [0, 1, 2, 3]],
    ["round-trip", [0, 1, 2, 3, 0]],
  ] satisfies Array<[RouteMode, number[]]>)
  ("FAST соблюдает ограничение %s", (mode, expectedShape) => {
    const points: GeoPoint[] = [
      { lat: 43, lon: 76 }, { lat: 43.01, lon: 76.01 },
      { lat: 43.02, lon: 76.02 }, { lat: 43.03, lon: 76.03 },
    ];
    const result = multiStartNearestNeighbor(buildCoordinateMatrix(points), mode);
    expect(result.orderedPointIndexes[0]).toBe(0);
    expect(result.orderedPointIndexes.length).toBe(expectedShape.length);
    if (mode === "fixed-finish") expect(result.orderedPointIndexes.at(-1)).toBe(3);
    if (mode === "round-trip") expect(result.orderedPointIndexes.at(-1)).toBe(0);
  });

  it("BALANCED работает с асимметричной дорожной матрицей", () => {
    const result = multiStartNearestNeighbor(matrix([[0, 9, 1], [1, 0, 9], [9, 1, 0]]), "free-finish");
    expect(result.orderedPointIndexes).toEqual([0, 2, 1]);
  });
});
