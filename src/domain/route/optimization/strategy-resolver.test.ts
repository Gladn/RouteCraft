import { describe, expect, it } from "vitest";
import { resolveOptimizationAlgorithm } from "./strategy-resolver";

describe("resolveOptimizationAlgorithm", () => {
  it("выбирает координатную стратегию для FAST", () => {
    expect(resolveOptimizationAlgorithm("fast", 100)).toBe("haversine-multistart-2opt");
  });

  it("выбирает дорожную эвристику для BALANCED", () => {
    expect(resolveOptimizationAlgorithm("balanced", 20)).toBe("road-matrix-multistart-2opt");
  });

  it("переключает MAX между brute force, Held–Karp и deep search", () => {
    expect(resolveOptimizationAlgorithm("max", 8)).toBe("brute-force");
    expect(resolveOptimizationAlgorithm("max", 9)).toBe("held-karp");
    expect(resolveOptimizationAlgorithm("max", 16)).toBe("deep-search");
  });
});
