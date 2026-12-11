import { describe, expect, it } from "vitest";
import { RouteUnavailableError } from "../../route.errors";
import type { RouteMatrix } from "../../route.types";
import { optimizeWithStrategy } from "../optimize";
import { bruteForce } from "./brute-force";
import { heldKarp } from "./held-karp";

const completeMatrix = (pointCount: number): RouteMatrix =>
  Array.from({ length: pointCount }, (_, from) =>
    Array.from({ length: pointCount }, (_, to) => {
      const value = from === to ? 0 : ((from * 17 + to * 7) % 23) + 1;
      return { durationSeconds: value, distanceMeters: value * 10 };
    }));

describe("exact and deep strategies", () => {
  it("Held–Karp совпадает с brute force на малом наборе", () => {
    const source = completeMatrix(7);
    expect(heldKarp(source, "free-finish").durationSeconds)
      .toBe(bruteForce(source, "free-finish").durationSeconds);
  });

  it("Held–Karp поддерживает fixed finish", () => {
    const result = heldKarp(completeMatrix(8), "fixed-finish");
    expect(result.orderedPointIndexes[0]).toBe(0);
    expect(result.orderedPointIndexes.at(-1)).toBe(7);
  });

  it("Held–Karp поддерживает round trip", () => {
    const result = heldKarp(completeMatrix(8), "round-trip");
    expect(result.orderedPointIndexes[0]).toBe(0);
    expect(result.orderedPointIndexes.at(-1)).toBe(0);
  });

  it("исключает недоступные сегменты и сообщает отсутствие полного маршрута", () => {
    const blocked: RouteMatrix = [
      [{ durationSeconds: 0, distanceMeters: 0 }, { durationSeconds: 1, distanceMeters: 1 }, { durationSeconds: null, distanceMeters: null }],
      [{ durationSeconds: 1, distanceMeters: 1 }, { durationSeconds: 0, distanceMeters: 0 }, { durationSeconds: null, distanceMeters: null }],
      [{ durationSeconds: 1, distanceMeters: 1 }, { durationSeconds: null, distanceMeters: null }, { durationSeconds: 0, distanceMeters: 0 }],
    ];
    expect(() => heldKarp(blocked, "free-finish")).toThrow(RouteUnavailableError);
  });

  it("proven выставляется только точным стратегиям", () => {
    const source = completeMatrix(6);
    const exact = optimizeWithStrategy(source, "free-finish", "max", "held-karp", 10);
    const approximate = optimizeWithStrategy(source, "free-finish", "balanced", "road-matrix-multistart-2opt", 10);
    expect(exact.optimalityStatus).toBe("proven");
    expect(approximate.optimalityStatus).toBe("approximate");
  });

  it("deep search никогда не объявляет доказанный оптимум", () => {
    const result = optimizeWithStrategy(completeMatrix(17), "free-finish", "max", "deep-search", 5);
    expect(result.optimalityStatus).toBe("best-found");
    expect(result.optimalityStatus).not.toBe("proven");
  });
});
