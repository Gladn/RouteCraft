import type { RouteMatrix, RouteMode } from "../../route.types";
import { calculateRouteTotals } from "../route-paths";
import { multiStartNearestNeighbor } from "../heuristics/multi-start-nearest-neighbor";
import { twoOpt } from "../heuristics/two-opt";
import type { RouteCandidate } from "../types";

export type DeepSearchResult = RouteCandidate & {
  improvementsFound: number;
  iterations: number;
};

export function deepSearch(
  matrix: RouteMatrix,
  mode: RouteMode,
  timeBudgetMs: number,
): DeepSearchResult {
  let best = multiStartNearestNeighbor(matrix, mode);
  let improvementsFound = 0;
  let iterations = 0;
  let idleIterations = 0;
  let seed = matrix.length * 2_654_435_761;
  const deadline = Date.now() + Math.max(1, timeBudgetMs);
  const lastMutablePosition = mode === "free-finish"
    ? best.orderedPointIndexes.length - 1
    : best.orderedPointIndexes.length - 2;
  const maximumIterations = Math.max(2_000, matrix.length * 500);
  const maximumIdleIterations = Math.max(1_000, matrix.length * 100);

  while (Date.now() < deadline && iterations < maximumIterations && idleIterations < maximumIdleIterations) {
    seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
    const left = 1 + seed % Math.max(1, lastMutablePosition);
    seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
    const right = 1 + seed % Math.max(1, lastMutablePosition);
    if (left === right) {
      idleIterations += 1;
      iterations += 1;
      continue;
    }
    const kicked = [...best.orderedPointIndexes];
    [kicked[left], kicked[right]] = [kicked[right], kicked[left]];
    const kickedTotals = calculateRouteTotals(matrix, kicked);
    if (kickedTotals && kickedTotals.durationSeconds < best.durationSeconds) {
      best = twoOpt(matrix, kicked, mode) ?? { orderedPointIndexes: kicked, ...kickedTotals };
      improvementsFound += 1;
      idleIterations = 0;
    } else {
      idleIterations += 1;
    }
    iterations += 1;
  }
  return { ...best, improvementsFound, iterations };
}
