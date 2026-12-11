import { buildConstraintCompliantPath, validateRouteConstraints } from "../constraints";
import { RouteUnavailableError } from "../route.errors";
import { permutations } from "../route-permutations";
import type { RouteMatrix, RouteMode } from "../route.types";
import { optimizeWithStrategy } from "./optimize";
import { evaluateRoute, compareRouteScores, type RouteEvaluationContext } from "./route-score";
import {
  buildRoutePath,
  calculateRouteTotals,
  getMutableDestinationIndexes,
} from "./route-paths";
import type {
  OptimizationAlgorithm,
  OptimizationMode,
  OptimizationResult,
  RouteObjective,
} from "./types";

function objectiveMatrix(matrix: RouteMatrix, objective: RouteObjective): RouteMatrix {
  if (objective === "fastest") return matrix;
  return matrix.map((row) => row.map((cell) => {
    if (cell.durationSeconds === null || cell.distanceMeters === null) return cell;
    const objectiveCost = objective === "shortest"
      ? cell.distanceMeters
      : ((cell.durationSeconds / 3_600) + (cell.distanceMeters / 100_000)) * 1_000_000;
    return { ...cell, durationSeconds: objectiveCost };
  }));
}

function hasAdvancedRules(context: RouteEvaluationContext): boolean {
  return Boolean(
    context.plannedStartAt
    || context.constraints.precedence.length
    || context.constraints.stops.some((stop) => (
      stop.orderConstraint && stop.orderConstraint !== "none"
    ) || stop.priority === "high" || stop.timeWindow || (stop.serviceDurationMinutes ?? 0) > 0),
  );
}

function exactAdvancedSearch(
  matrix: RouteMatrix,
  mode: RouteMode,
  context: RouteEvaluationContext,
): { path: number[]; evaluation: NonNullable<ReturnType<typeof evaluateRoute>> } {
  const mutable = getMutableDestinationIndexes(matrix.length, mode);
  let best: { path: number[]; evaluation: NonNullable<ReturnType<typeof evaluateRoute>> } | null = null;
  for (const order of permutations(mutable)) {
    const path = buildRoutePath(order, matrix.length, mode);
    const evaluation = evaluateRoute(matrix, path, context);
    if (!evaluation || evaluation.score.hardConstraintViolations) continue;
    if (!best || compareRouteScores(evaluation.score, best.evaluation.score, context.objective) < 0) {
      best = { path, evaluation };
    }
  }
  if (!best) throw new RouteUnavailableError();
  return best;
}

function improveAdvancedPath(
  matrix: RouteMatrix,
  initialPath: readonly number[],
  mode: RouteMode,
  context: RouteEvaluationContext,
): { path: number[]; evaluation: NonNullable<ReturnType<typeof evaluateRoute>>; improvements: number } {
  const compliant = buildConstraintCompliantPath(initialPath, context.constraints, mode);
  if (!compliant) throw new Error("Эти ограничения порядка противоречат друг другу.");
  let path = compliant;
  let evaluation = evaluateRoute(matrix, path, context);
  if (!evaluation || evaluation.score.hardConstraintViolations) throw new RouteUnavailableError();
  let improvements = 0;
  const lastMutablePosition = mode === "free-finish" ? path.length - 1 : path.length - 2;
  const maximumPasses = path.length > 50 ? 2 : path.length > 20 ? 4 : 12;

  for (let pass = 0; pass < maximumPasses; pass += 1) {
    let improved = false;
    for (let left = 1; left < lastMutablePosition; left += 1) {
      for (let right = left + 1; right <= lastMutablePosition; right += 1) {
        const candidatePath = Array.from(path);
        [candidatePath[left], candidatePath[right]] = [candidatePath[right], candidatePath[left]];
        const candidate = evaluateRoute(matrix, candidatePath, context);
        if (!candidate || candidate.score.hardConstraintViolations) continue;
        if (compareRouteScores(candidate.score, evaluation.score, context.objective) < 0) {
          path = candidatePath;
          evaluation = candidate;
          improvements += 1;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return { path, evaluation, improvements };
}

export function optimizeForObjective(
  matrix: RouteMatrix,
  routeMode: RouteMode,
  optimizationMode: OptimizationMode,
  algorithm: OptimizationAlgorithm,
  deepSearchTimeMs: number,
  context: RouteEvaluationContext,
): OptimizationResult {
  const validation = validateRouteConstraints(context.constraints, matrix.length - 1, routeMode);
  if (!validation.valid) throw new Error(validation.errors[0]);
  const startedAt = performance.now();
  const base = optimizeWithStrategy(
    objectiveMatrix(matrix, context.objective),
    routeMode,
    optimizationMode,
    algorithm,
    deepSearchTimeMs,
  );

  if (!hasAdvancedRules(context)) {
    const totals = calculateRouteTotals(matrix, base.orderedPointIndexes);
    if (!totals) throw new RouteUnavailableError();
    return { ...base, ...totals, calculationTimeMs: performance.now() - startedAt };
  }

  if (algorithm === "brute-force") {
    const exact = exactAdvancedSearch(matrix, routeMode, context);
    const totals = calculateRouteTotals(matrix, exact.path);
    if (!totals) throw new RouteUnavailableError();
    return {
      ...base,
      ...totals,
      orderedPointIndexes: exact.path,
      optimalityStatus: "proven",
      calculationTimeMs: performance.now() - startedAt,
    };
  }

  const improved = improveAdvancedPath(matrix, base.orderedPointIndexes, routeMode, context);
  const totals = calculateRouteTotals(matrix, improved.path);
  if (!totals) throw new RouteUnavailableError();
  return {
    ...base,
    ...totals,
    orderedPointIndexes: improved.path,
    optimalityStatus: optimizationMode === "max" ? "best-found" : "approximate",
    improvementsFound: improved.improvements,
    calculationTimeMs: performance.now() - startedAt,
  };
}
