import type { RouteMatrix, RouteMode } from "../../route.types";
import type { RouteCandidate } from "../types";
import {
  buildRoutePath,
  calculateRouteTotals,
  getMutableDestinationIndexes,
} from "../route-paths";

export function nearestNeighbor(
  matrix: RouteMatrix,
  mode: RouteMode,
  firstDestination?: number,
): RouteCandidate | null {
  const unvisited = new Set(getMutableDestinationIndexes(matrix.length, mode));
  const order: number[] = [];
  let current = 0;

  if (firstDestination !== undefined) {
    const duration = matrix[0]?.[firstDestination]?.durationSeconds;
    if (!unvisited.has(firstDestination) || duration === null || duration === undefined) return null;
    order.push(firstDestination);
    unvisited.delete(firstDestination);
    current = firstDestination;
  }

  while (unvisited.size) {
    let next: number | null = null;
    let bestDuration = Number.POSITIVE_INFINITY;
    for (const candidate of unvisited) {
      const duration = matrix[current]?.[candidate]?.durationSeconds;
      if (duration !== null && duration !== undefined && duration < bestDuration) {
        next = candidate;
        bestDuration = duration;
      }
    }
    if (next === null) return null;
    order.push(next);
    unvisited.delete(next);
    current = next;
  }

  const path = buildRoutePath(order, matrix.length, mode);
  const totals = calculateRouteTotals(matrix, path);
  return totals ? { orderedPointIndexes: path, ...totals } : null;
}
