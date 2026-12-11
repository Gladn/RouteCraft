export type OptimizationMode = "fast" | "balanced" | "max";

export type RouteObjective = "fastest" | "shortest" | "balanced";

export type OptimizationAlgorithm =
  | "haversine-multistart-2opt"
  | "road-matrix-multistart-2opt"
  | "brute-force"
  | "held-karp"
  | "deep-search";

export type OptimalityStatus = "proven" | "best-found" | "approximate";

export type RouteCandidate = {
  orderedPointIndexes: number[];
  durationSeconds: number;
  distanceMeters: number;
};

export type RouteScore = {
  hardConstraintViolations: number;
  timeWindowViolations: number;
  totalLatenessSeconds: number;
  durationSeconds: number;
  distanceMeters: number;
  priorityPenalty: number;
};

export type OptimizationDiagnostics = {
  statesExplored?: number;
  approximateMemoryBytes?: number;
  iterations?: number;
};

export type OptimizationResult = RouteCandidate & {
  optimizationMode: OptimizationMode;
  algorithm: OptimizationAlgorithm;
  optimalityStatus: OptimalityStatus;
  calculationTimeMs: number;
  improvementsFound?: number;
  diagnostics?: OptimizationDiagnostics;
};
