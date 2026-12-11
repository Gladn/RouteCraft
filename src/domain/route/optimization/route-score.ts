import { routeSatisfiesConstraints } from "../constraints";
import { calculateRouteSchedule, type RouteSchedule } from "../schedule";
import type { RoutePlanningConstraints } from "../stop.types";
import type { RouteMatrix } from "../route.types";
import { calculateRouteTotals } from "./route-paths";
import type { RouteObjective, RouteScore } from "./types";

export type RouteEvaluationContext = {
  objective: RouteObjective;
  constraints: RoutePlanningConstraints;
  plannedStartAt?: string;
};

export type RouteEvaluation = {
  score: RouteScore;
  schedule: RouteSchedule | null;
};

export function evaluateRoute(
  matrix: RouteMatrix,
  path: readonly number[],
  context: RouteEvaluationContext,
): RouteEvaluation | null {
  const totals = calculateRouteTotals(matrix, path);
  if (!totals) return null;
  const schedule = context.plannedStartAt
    ? calculateRouteSchedule(matrix, path, context.constraints.stops, context.plannedStartAt)
    : null;
  const order = path[0] === 0 ? path.slice(1) : Array.from(path);
  const destinationOrder = order.at(-1) === 0 ? order.slice(0, -1) : order;
  const positionByPoint = new Map(destinationOrder.map((pointIndex, index) => [pointIndex, index + 1]));
  const highPriorityStops = context.constraints.stops.filter((stop) => stop.priority === "high");
  const lastPosition = Math.max(1, destinationOrder.length - 1);
  const priorityPenalty = highPriorityStops.length
    ? highPriorityStops.reduce((total, stop) => {
        const position = positionByPoint.get(stop.pointIndex) ?? destinationOrder.length;
        return total + Math.max(0, position - 1) / lastPosition;
      }, 0) / highPriorityStops.length
    : 0;
  return {
    schedule,
    score: {
      hardConstraintViolations: routeSatisfiesConstraints(path, context.constraints) ? 0 : 1,
      timeWindowViolations: schedule?.timeWindowViolations ?? 0,
      totalLatenessSeconds: schedule?.totalLatenessSeconds ?? 0,
      durationSeconds: schedule?.totalDurationSeconds ?? totals.durationSeconds,
      distanceMeters: totals.distanceMeters,
      priorityPenalty,
    },
  };
}

function objectiveValue(score: RouteScore, objective: RouteObjective): number {
  if (objective === "fastest") return score.durationSeconds;
  if (objective === "shortest") return score.distanceMeters;
  // Equal-weight normalized hours and 100 km units.
  return (score.durationSeconds / 3_600) + (score.distanceMeters / 100_000);
}

function priorityWeight(objective: RouteObjective): number {
  // The bounded weight is about one minute for fastest, 500 meters for shortest,
  // and a small normalized compromise for balanced. Hard rules are compared first.
  if (objective === "fastest") return 60;
  if (objective === "shortest") return 500;
  return 0.005;
}

export function compareRouteScores(
  left: RouteScore,
  right: RouteScore,
  objective: RouteObjective,
): number {
  const hard = left.hardConstraintViolations - right.hardConstraintViolations;
  if (hard) return hard;
  const windows = left.timeWindowViolations - right.timeWindowViolations;
  if (windows) return windows;
  const lateness = left.totalLatenessSeconds - right.totalLatenessSeconds;
  if (lateness) return lateness;
  const leftObjective = objectiveValue(left, objective);
  const rightObjective = objectiveValue(right, objective);
  const softDifference = (leftObjective + left.priorityPenalty * priorityWeight(objective))
    - (rightObjective + right.priorityPenalty * priorityWeight(objective));
  if (softDifference) return softDifference;
  const objectiveDifference = leftObjective - rightObjective;
  if (objectiveDifference) return objectiveDifference;
  return objective === "shortest"
    ? left.durationSeconds - right.durationSeconds
    : left.distanceMeters - right.distanceMeters;
}
