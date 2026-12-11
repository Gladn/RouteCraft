import { describe, expect, it } from "vitest";
import { RouteUnavailableError } from "./route.errors";
import { optimizeRoute } from "./route-optimizer";
import type { RouteMatrix } from "./route.types";

const cell = (durationSeconds: number | null, distanceMeters = durationSeconds) => ({
  durationSeconds,
  distanceMeters: durationSeconds === null ? null : distanceMeters,
});

const matrix = (values: (number | null)[][]): RouteMatrix =>
  values.map((row) => row.map((value) => cell(value)));

describe("optimizeRoute", () => {
  it("выбирает A-B-C, когда он быстрее A-C-B", () => {
    const result = optimizeRoute(matrix([[0, 2, 9], [2, 0, 2], [2, 9, 0]]), "free-finish");
    expect(result.orderedPointIndexes).toEqual([0, 1, 2]);
    expect(result.durationSeconds).toBe(4);
  });

  it("выбирает A-C-B, когда он быстрее A-B-C", () => {
    const result = optimizeRoute(matrix([[0, 9, 2], [2, 0, 2], [2, 2, 0]]), "free-finish");
    expect(result.orderedPointIndexes).toEqual([0, 2, 1]);
  });

  it("оставляет последнюю точку фиксированным финишем", () => {
    const result = optimizeRoute(matrix([
      [0, 8, 1, 9], [8, 0, 1, 1], [8, 1, 0, 8], [8, 8, 8, 0],
    ]), "fixed-finish");
    expect(result.orderedPointIndexes).toEqual([0, 2, 1, 3]);
  });

  it("учитывает возврат к старту", () => {
    const result = optimizeRoute(matrix([[0, 1, 4], [9, 0, 1], [1, 5, 0]]), "round-trip");
    expect(result.orderedPointIndexes).toEqual([0, 1, 2, 0]);
    expect(result.durationSeconds).toBe(3);
  });

  it("исключает перестановку с недоступным сегментом", () => {
    const result = optimizeRoute(matrix([[0, 1, 3], [1, 0, null], [1, 1, 0]]), "free-finish");
    expect(result.orderedPointIndexes).toEqual([0, 2, 1]);
  });

  it("выбрасывает понятную ошибку, если полного маршрута нет", () => {
    expect(() => optimizeRoute(matrix([[0, 1, null], [1, 0, null], [1, null, 0]]), "free-finish"))
      .toThrow(RouteUnavailableError);
  });

  it("использует направленную асимметричную матрицу", () => {
    const result = optimizeRoute(matrix([[0, 2, 2], [20, 0, 10], [1, 1, 0]]), "free-finish");
    expect(result.orderedPointIndexes).toEqual([0, 2, 1]);
    expect(result.durationSeconds).toBe(3);
  });

  it("быстро строит маршрут для 20 точек назначения", () => {
    const pointCount = 21;
    const largeMatrix = matrix(Array.from({ length: pointCount }, (_, from) =>
      Array.from({ length: pointCount }, (_, to) => from === to ? 0 : Math.abs(from - to) + 1),
    ));

    const result = optimizeRoute(largeMatrix, "round-trip");

    expect(result.algorithm).toBe("road-matrix-multistart-2opt");
    expect(result.orderedPointIndexes[0]).toBe(0);
    expect(result.orderedPointIndexes.at(-1)).toBe(0);
    expect(new Set(result.orderedPointIndexes.slice(1, -1)).size).toBe(20);
  });
});
