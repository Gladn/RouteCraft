import { RouteUnavailableError } from "../route.errors";
import type { RouteMatrix, RouteMode, RouteTotals } from "../route.types";

export function assertRouteMatrix(matrix: RouteMatrix): void {
  if (matrix.length < 3 || matrix.some((row) => row.length !== matrix.length)) {
    throw new Error("Матрица маршрутов должна быть квадратной и содержать старт и минимум две точки.");
  }
}

export function calculateRouteTotals(
  matrix: RouteMatrix,
  orderedPointIndexes: readonly number[],
): RouteTotals | null {
  let durationSeconds = 0;
  let distanceMeters = 0;
  for (let index = 0; index < orderedPointIndexes.length - 1; index += 1) {
    const cell = matrix[orderedPointIndexes[index]]?.[orderedPointIndexes[index + 1]];
    if (!cell || cell.durationSeconds === null || cell.distanceMeters === null) return null;
    durationSeconds += cell.durationSeconds;
    distanceMeters += cell.distanceMeters;
  }
  return { durationSeconds, distanceMeters };
}

export function getCurrentOrder(pointCount: number, mode: RouteMode): number[] {
  const order = Array.from({ length: pointCount }, (_, index) => index);
  return mode === "round-trip" ? [...order, 0] : order;
}

export function getMutableDestinationIndexes(pointCount: number, mode: RouteMode): number[] {
  const destinations = Array.from({ length: pointCount - 1 }, (_, index) => index + 1);
  return mode === "fixed-finish" ? destinations.slice(0, -1) : destinations;
}

export function buildRoutePath(
  mutableOrder: readonly number[],
  pointCount: number,
  mode: RouteMode,
): number[] {
  if (mode === "fixed-finish") return [0, ...mutableOrder, pointCount - 1];
  if (mode === "round-trip") return [0, ...mutableOrder, 0];
  return [0, ...mutableOrder];
}

export function requireRouteTotals(matrix: RouteMatrix, path: number[]): RouteTotals {
  const totals = calculateRouteTotals(matrix, path);
  if (!totals) throw new RouteUnavailableError();
  return totals;
}
