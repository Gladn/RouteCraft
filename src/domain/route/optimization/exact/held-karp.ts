import { RouteUnavailableError } from "../../route.errors";
import type { RouteMatrix, RouteMode } from "../../route.types";
import {
  buildRoutePath,
  calculateRouteTotals,
  getMutableDestinationIndexes,
} from "../route-paths";
import type { RouteCandidate } from "../types";

export type HeldKarpResult = RouteCandidate & {
  statesExplored: number;
  approximateMemoryBytes: number;
};

export function heldKarp(matrix: RouteMatrix, mode: RouteMode): HeldKarpResult {
  const mutable = getMutableDestinationIndexes(matrix.length, mode);
  const mutableCount = mutable.length;
  if (mutableCount === 0) {
    const path = buildRoutePath([], matrix.length, mode);
    const totals = calculateRouteTotals(matrix, path);
    if (!totals) throw new RouteUnavailableError();
    return { orderedPointIndexes: path, ...totals, statesExplored: 1, approximateMemoryBytes: 0 };
  }
  if (mutableCount > 20) throw new Error("Held–Karp supports at most 20 mutable points.");

  const subsetCount = 1 << mutableCount;
  const entryCount = subsetCount * mutableCount;
  const costs = new Float64Array(entryCount);
  costs.fill(Number.POSITIVE_INFINITY);
  const previous = new Int16Array(entryCount);
  previous.fill(-1);
  let statesExplored = 0;

  for (let index = 0; index < mutableCount; index += 1) {
    const duration = matrix[0]?.[mutable[index]]?.durationSeconds;
    if (duration === null || duration === undefined) continue;
    costs[(1 << index) * mutableCount + index] = duration;
    statesExplored += 1;
  }

  for (let mask = 1; mask < subsetCount; mask += 1) {
    for (let last = 0; last < mutableCount; last += 1) {
      if ((mask & (1 << last)) === 0) continue;
      const currentCost = costs[mask * mutableCount + last];
      if (!Number.isFinite(currentCost)) continue;
      for (let next = 0; next < mutableCount; next += 1) {
        if (mask & (1 << next)) continue;
        const duration = matrix[mutable[last]]?.[mutable[next]]?.durationSeconds;
        if (duration === null || duration === undefined) continue;
        const nextMask = mask | (1 << next);
        const entry = nextMask * mutableCount + next;
        const candidateCost = currentCost + duration;
        if (candidateCost < costs[entry]) {
          if (!Number.isFinite(costs[entry])) statesExplored += 1;
          costs[entry] = candidateCost;
          previous[entry] = last;
        }
      }
    }
  }

  const fullMask = subsetCount - 1;
  let bestLast = -1;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let last = 0; last < mutableCount; last += 1) {
    let candidateCost = costs[fullMask * mutableCount + last];
    if (!Number.isFinite(candidateCost)) continue;
    const finish = mode === "round-trip" ? 0 : mode === "fixed-finish" ? matrix.length - 1 : null;
    if (finish !== null) {
      const duration = matrix[mutable[last]]?.[finish]?.durationSeconds;
      if (duration === null || duration === undefined) continue;
      candidateCost += duration;
    }
    if (candidateCost < bestCost) {
      bestCost = candidateCost;
      bestLast = last;
    }
  }
  if (bestLast < 0) throw new RouteUnavailableError();

  const reversedOrder: number[] = [];
  let mask = fullMask;
  let last = bestLast;
  while (last >= 0) {
    reversedOrder.push(mutable[last]);
    const nextLast = previous[mask * mutableCount + last];
    mask ^= 1 << last;
    last = nextLast;
  }
  const path = buildRoutePath(reversedOrder.reverse(), matrix.length, mode);
  const totals = calculateRouteTotals(matrix, path);
  if (!totals) throw new RouteUnavailableError();
  return {
    orderedPointIndexes: path,
    ...totals,
    statesExplored,
    approximateMemoryBytes: costs.byteLength + previous.byteLength,
  };
}
