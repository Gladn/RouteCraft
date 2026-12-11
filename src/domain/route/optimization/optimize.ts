import type { RouteMatrix, RouteMode } from "../route.types";
import { assertRouteMatrix } from "./route-paths";
import { deepSearch } from "./deep/deep-search";
import { bruteForce } from "./exact/brute-force";
import { heldKarp } from "./exact/held-karp";
import { multiStartNearestNeighbor } from "./heuristics/multi-start-nearest-neighbor";
import type {
  OptimizationAlgorithm,
  OptimizationMode,
  OptimizationResult,
  RouteCandidate,
} from "./types";

export function optimizeWithStrategy(
  matrix: RouteMatrix,
  routeMode: RouteMode,
  optimizationMode: OptimizationMode,
  algorithm: OptimizationAlgorithm,
  deepSearchTimeMs: number,
): OptimizationResult {
  assertRouteMatrix(matrix);
  const startedAt = performance.now();
  let candidate: RouteCandidate;
  let optimalityStatus: OptimizationResult["optimalityStatus"];
  let improvementsFound: number | undefined;
  let diagnostics: OptimizationResult["diagnostics"];

  if (algorithm === "brute-force") {
    candidate = bruteForce(matrix, routeMode);
    optimalityStatus = "proven";
  } else if (algorithm === "held-karp") {
    const result = heldKarp(matrix, routeMode);
    candidate = result;
    optimalityStatus = "proven";
    diagnostics = {
      statesExplored: result.statesExplored,
      approximateMemoryBytes: result.approximateMemoryBytes,
    };
  } else if (algorithm === "deep-search") {
    const result = deepSearch(matrix, routeMode, deepSearchTimeMs);
    candidate = result;
    optimalityStatus = "best-found";
    improvementsFound = result.improvementsFound;
    diagnostics = { iterations: result.iterations };
  } else {
    candidate = multiStartNearestNeighbor(matrix, routeMode);
    optimalityStatus = "approximate";
  }

  return {
    ...candidate,
    optimizationMode,
    algorithm,
    optimalityStatus,
    calculationTimeMs: performance.now() - startedAt,
    improvementsFound,
    diagnostics,
  };
}
