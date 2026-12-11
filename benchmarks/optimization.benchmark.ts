import { describe, expect, it } from "vitest";
import { deepSearch } from "@/domain/route/optimization/deep/deep-search";
import { bruteForce } from "@/domain/route/optimization/exact/brute-force";
import { heldKarp } from "@/domain/route/optimization/exact/held-karp";
import { buildCoordinateMatrix } from "@/domain/route/optimization/fast/build-coordinate-matrix";
import { multiStartNearestNeighbor } from "@/domain/route/optimization/heuristics/multi-start-nearest-neighbor";
import type { RouteMatrix } from "@/domain/route/route.types";

type BenchmarkRecord = {
  algorithm: string;
  destinationCount: number;
  executionTimeMs: number;
  resultDuration: number;
  improvementsFound: number;
  statesExplored?: number;
  approximateMemoryMb?: number;
  heapDeltaMb: number;
};

const buildMatrix = (destinationCount: number): RouteMatrix => {
  const pointCount = destinationCount + 1;
  return Array.from({ length: pointCount }, (_, from) =>
    Array.from({ length: pointCount }, (_, to) => {
      const value = from === to ? 0 : ((from * 97 + to * 53 + Math.abs(from - to) * 11) % 500) + 30;
      return { durationSeconds: value, distanceMeters: value * 12 };
    }));
};

function measure(
  algorithm: string,
  destinationCount: number,
  operation: () => {
    durationSeconds: number;
    improvementsFound?: number;
    statesExplored?: number;
    approximateMemoryBytes?: number;
  },
): BenchmarkRecord {
  const heapBefore = process.memoryUsage().heapUsed;
  const startedAt = performance.now();
  const result = operation();
  const executionTimeMs = performance.now() - startedAt;
  const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / 1024 / 1024;
  const record: BenchmarkRecord = {
    algorithm,
    destinationCount,
    executionTimeMs: Number(executionTimeMs.toFixed(2)),
    resultDuration: result.durationSeconds,
    improvementsFound: result.improvementsFound ?? 0,
    statesExplored: result.statesExplored,
    approximateMemoryMb: result.approximateMemoryBytes === undefined
      ? undefined
      : Number((result.approximateMemoryBytes / 1024 / 1024).toFixed(2)),
    heapDeltaMb: Number(heapDeltaMb.toFixed(2)),
  };
  console.info(`BENCHMARK ${JSON.stringify(record)}`);
  return record;
}

describe("optimization benchmarks", () => {
  it("100 destinations / FAST", () => {
    const points = Array.from({ length: 101 }, (_, index) => ({
      lat: 43 + (index % 10) * 0.01,
      lon: 76 + Math.floor(index / 10) * 0.01,
    }));
    const coordinateMatrix = buildCoordinateMatrix(points);
    expect(measure("haversine-multistart-2opt", 100, () =>
      multiStartNearestNeighbor(coordinateMatrix, "free-finish")).resultDuration).toBeGreaterThan(0);
  });

  it("8 destinations / brute force", () => {
    expect(measure("brute-force", 8, () => bruteForce(buildMatrix(8), "free-finish")).resultDuration).toBeGreaterThan(0);
  });

  for (const destinationCount of [10, 12, 15]) {
    it(`${destinationCount} destinations / Held–Karp`, () => {
      expect(measure("held-karp", destinationCount, () => heldKarp(
        buildMatrix(destinationCount),
        "free-finish",
      )).statesExplored).toBeGreaterThan(0);
    });
  }

  for (const destinationCount of [16, 20]) {
    it(`${destinationCount} destinations / deep search`, () => {
      expect(measure("deep-search", destinationCount, () => deepSearch(
        buildMatrix(destinationCount),
        "free-finish",
        30_000,
      )).resultDuration).toBeGreaterThan(0);
    });
  }
});
