import type { RouteMatrix, RouteMode } from "../../route.types";
import type { RouteCandidate } from "../types";
import { calculateRouteTotals } from "../route-paths";

export function twoOpt(
  matrix: RouteMatrix,
  orderedPointIndexes: readonly number[],
  mode: RouteMode,
): RouteCandidate | null {
  let path = Array.from(orderedPointIndexes);
  const initialTotals = calculateRouteTotals(matrix, path);
  if (!initialTotals) return null;
  let totals = initialTotals;
  const lastMutablePosition = mode === "free-finish" ? path.length - 1 : path.length - 2;

  const maximumPasses = path.length > 50 ? 4 : path.length > 20 ? 10 : 30;
  for (let pass = 0; pass < maximumPasses; pass += 1) {
    let bestPath = path;
    let bestTotals: typeof totals = totals;
    for (let left = 1; left < lastMutablePosition; left += 1) {
      for (let right = left + 1; right <= lastMutablePosition; right += 1) {
        const candidatePath = [
          ...path.slice(0, left),
          ...path.slice(left, right + 1).reverse(),
          ...path.slice(right + 1),
        ];
        const candidateTotals = calculateRouteTotals(matrix, candidatePath);
        if (candidateTotals && candidateTotals.durationSeconds < bestTotals.durationSeconds) {
          bestPath = candidatePath;
          bestTotals = candidateTotals;
        }
      }
    }
    if (bestTotals.durationSeconds >= totals.durationSeconds) break;
    path = bestPath;
    totals = bestTotals;
  }
  return { orderedPointIndexes: path, ...totals };
}
