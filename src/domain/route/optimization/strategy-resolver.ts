import type { OptimizationAlgorithm, OptimizationMode } from "./types";

export function resolveOptimizationAlgorithm(
  mode: OptimizationMode,
  destinationCount: number,
): OptimizationAlgorithm {
  if (mode === "fast") return "haversine-multistart-2opt";
  if (mode === "balanced") return "road-matrix-multistart-2opt";
  if (destinationCount <= 8) return "brute-force";
  if (destinationCount <= 15) return "held-karp";
  return "deep-search";
}
