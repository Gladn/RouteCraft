import { RouteUnavailableError } from "../../route.errors";
import type { RouteMatrix, RouteMode } from "../../route.types";
import { getMutableDestinationIndexes } from "../route-paths";
import type { RouteCandidate } from "../types";
import { nearestNeighbor } from "./nearest-neighbor";
import { twoOpt } from "./two-opt";

export function multiStartNearestNeighbor(matrix: RouteMatrix, mode: RouteMode): RouteCandidate {
  const firstCandidates = getMutableDestinationIndexes(matrix.length, mode);
  const sampledCandidates = firstCandidates.length <= 16
    ? firstCandidates
    : Array.from({ length: 16 }, (_, index) =>
      firstCandidates[Math.round(index * (firstCandidates.length - 1) / 15)]);
  const starts: Array<number | undefined> = [undefined, ...new Set(sampledCandidates)];
  let best: RouteCandidate | null = null;
  for (const first of starts) {
    const initial = nearestNeighbor(matrix, mode, first);
    if (!initial) continue;
    const improved = twoOpt(matrix, initial.orderedPointIndexes, mode) ?? initial;
    if (!best || improved.durationSeconds < best.durationSeconds) best = improved;
  }
  if (!best) throw new RouteUnavailableError();
  return best;
}
