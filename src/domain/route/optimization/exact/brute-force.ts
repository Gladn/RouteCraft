import { RouteUnavailableError } from "../../route.errors";
import { permutations } from "../../route-permutations";
import type { RouteMatrix, RouteMode } from "../../route.types";
import {
  buildRoutePath,
  calculateRouteTotals,
  getMutableDestinationIndexes,
} from "../route-paths";
import type { RouteCandidate } from "../types";

export function bruteForce(matrix: RouteMatrix, mode: RouteMode): RouteCandidate {
  const mutable = getMutableDestinationIndexes(matrix.length, mode);
  let best: RouteCandidate | null = null;
  for (const order of permutations(mutable)) {
    const path = buildRoutePath(order, matrix.length, mode);
    const totals = calculateRouteTotals(matrix, path);
    if (totals && (!best || totals.durationSeconds < best.durationSeconds)) {
      best = { orderedPointIndexes: path, ...totals };
    }
  }
  if (!best) throw new RouteUnavailableError();
  return best;
}
