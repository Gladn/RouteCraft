import { EXACT_OPTIMIZATION_LIMIT } from "./route.constants";
import type { RouteMatrix, RouteMode } from "./route.types";
import { optimizeWithStrategy } from "./optimization/optimize";

export { calculateRouteTotals, getCurrentOrder } from "./optimization/route-paths";

/** Backwards-compatible facade kept for existing callers and tests. */
export function optimizeRoute(matrix: RouteMatrix, mode: RouteMode) {
  const exact = matrix.length - 1 <= EXACT_OPTIMIZATION_LIMIT;
  return optimizeWithStrategy(
    matrix,
    mode,
    exact ? "max" : "balanced",
    exact ? "brute-force" : "road-matrix-multistart-2opt",
    0,
  );
}
