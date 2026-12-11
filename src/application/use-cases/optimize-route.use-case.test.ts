import { describe, expect, it, vi } from "vitest";
import type { RouteGeometryPort, RouteMatrixPort } from "../ports/routing.port";
import { OptimizeRouteUseCase } from "./optimize-route.use-case";

describe("OptimizeRouteUseCase", () => {
  it("получает матрицу один раз и строит обе геометрии в правильном порядке", async () => {
    const getMatrix = vi.fn(async () => [
      [
        { durationSeconds: 0, distanceMeters: 0 },
        { durationSeconds: 10, distanceMeters: 100 },
        { durationSeconds: 1, distanceMeters: 10 },
      ],
      [
        { durationSeconds: 1, distanceMeters: 10 },
        { durationSeconds: 0, distanceMeters: 0 },
        { durationSeconds: 10, distanceMeters: 100 },
      ],
      [
        { durationSeconds: 1, distanceMeters: 10 },
        { durationSeconds: 1, distanceMeters: 10 },
        { durationSeconds: 0, distanceMeters: 0 },
      ],
    ]);
    const getRoute = vi.fn(async () => ({
      coordinates: [[76, 43], [78, 45], [77, 44]] as [number, number][],
      durationSeconds: 2,
      distanceMeters: 20,
    }));
    const useCase = new OptimizeRouteUseCase(
      { getMatrix } satisfies RouteMatrixPort,
      { getRoute } satisfies RouteGeometryPort,
      100,
    );
    const points = [
      { lat: 43, lon: 76 },
      { lat: 44, lon: 77 },
      { lat: 45, lon: 78 },
    ];

    const result = await useCase.execute({
      start: points[0],
      destinations: points.slice(1),
      routeMode: "free-finish",
      optimizationMode: "max",
    });

    expect(getMatrix).toHaveBeenCalledOnce();
    expect(result.optimized.orderedPointIndexes).toEqual([0, 2, 1]);
    expect(getRoute).toHaveBeenCalledTimes(2);
    expect(getRoute).toHaveBeenNthCalledWith(1, [points[0], points[2], points[1]]);
    expect(getRoute).toHaveBeenNthCalledWith(2, [points[0], points[1], points[2]]);
  });

  it("FAST не запрашивает дорожную матрицу", async () => {
    const getMatrix = vi.fn(async () => { throw new Error("matrix must not be called"); });
    const getRoute = vi.fn(async () => ({
      coordinates: [[76, 43], [77, 44], [78, 45]] as [number, number][],
      durationSeconds: 120,
      distanceMeters: 1_500,
    }));
    const useCase = new OptimizeRouteUseCase(
      { getMatrix } satisfies RouteMatrixPort,
      { getRoute } satisfies RouteGeometryPort,
      100,
    );

    const result = await useCase.execute({
      start: { lat: 43, lon: 76 },
      destinations: [{ lat: 44, lon: 77 }, { lat: 45, lon: 78 }],
      routeMode: "round-trip",
      optimizationMode: "fast",
    });

    expect(getMatrix).not.toHaveBeenCalled();
    expect(result.optimized.algorithm).toBe("haversine-multistart-2opt");
    expect(result.optimized.optimalityStatus).toBe("approximate");
  });

  it("returns balanced and fastest when optional shortest geometry fails", async () => {
    const high = { durationSeconds: 100_000, distanceMeters: 100_000 };
    const matrix = Array.from({ length: 4 }, (_, from) =>
      Array.from({ length: 4 }, (_, to) => from === to
        ? { durationSeconds: 0, distanceMeters: 0 }
        : { ...high }),
    );
    const set = (from: number, to: number, durationSeconds: number, distanceMeters: number) => {
      matrix[from][to] = { durationSeconds, distanceMeters };
    };
    // Fastest: 0-1-2-3. Shortest: 0-3-2-1. Balanced: 0-2-1-3.
    set(0, 1, 1, 50_000); set(1, 2, 1, 50_000); set(2, 3, 1, 50_000);
    set(0, 3, 5_000, 1); set(3, 2, 5_000, 1); set(2, 1, 100, 1);
    set(0, 2, 100, 100); set(1, 3, 100, 100);

    const getRoute = vi.fn(async (orderedPoints: { lat: number; lon: number }[]) => {
      const order = orderedPoints.map((point) => point.lon).join(",");
      if (order === "0,3,2,1") throw new Error("optional shortest unavailable");
      return {
        coordinates: orderedPoints.map((point) => [point.lon, point.lat] as [number, number]),
        durationSeconds: 120,
        distanceMeters: 1_500,
      };
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const useCase = new OptimizeRouteUseCase(
      { getMatrix: async () => matrix },
      { getRoute },
      100,
    );
    const result = await useCase.execute({
      start: { lat: 40, lon: 0 },
      destinations: [1, 2, 3].map((lon) => ({ lat: 40, lon })),
      routeMode: "free-finish",
      optimizationMode: "max",
      objective: "balanced",
    });

    expect(result.objective).toBe("balanced");
    expect(result.variants?.map((variant) => variant.objective)).toEqual(["balanced", "fastest"]);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({
      event: "optional_route_variant_failed",
      variant: "shortest",
    }));
    warn.mockRestore();
  });
});
