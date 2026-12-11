import { describe, expect, it } from "vitest";
import { optimizeRouteRequestSchema } from "./request-schemas";

const point = (index: number) => ({ lat: 43 + index * 0.001, lon: 76 + index * 0.001 });

describe("optimizeRouteRequestSchema", () => {
  it("разрешает FAST до 100 адресов", () => {
    const result = optimizeRouteRequestSchema.safeParse({
      routeMode: "free-finish",
      optimizationMode: "fast",
      start: point(0),
      destinations: Array.from({ length: 100 }, (_, index) => point(index + 1)),
    });
    expect(result.success).toBe(true);
  });

  it("limits FAST with a schedule to 30 destinations", () => {
    const request = (count: number) => ({
      routeMode: "free-finish" as const,
      optimizationMode: "fast" as const,
      start: point(0),
      destinations: Array.from({ length: count }, (_, index) => point(index + 1)),
      plannedStartAt: "2026-07-16T09:00:00.000+05:00",
    });
    expect(optimizeRouteRequestSchema.safeParse(request(30)).success).toBe(true);
    expect(optimizeRouteRequestSchema.safeParse(request(31)).success).toBe(false);
  });

  it("разрешает BALANCED до 30 адресов и отклоняет 31", () => {
    const valid = optimizeRouteRequestSchema.safeParse({
      routeMode: "free-finish",
      optimizationMode: "balanced",
      start: point(0),
      destinations: Array.from({ length: 30 }, (_, index) => point(index + 1)),
    });
    const invalid = optimizeRouteRequestSchema.safeParse({
      routeMode: "free-finish",
      optimizationMode: "balanced",
      start: point(0),
      destinations: Array.from({ length: 31 }, (_, index) => point(index + 1)),
    });
    expect(valid.success).toBe(true);
    expect(invalid.success).toBe(false);
  });

  it("разрешает точный режим до 15 адресов и отклоняет 16", () => {
    const valid = optimizeRouteRequestSchema.safeParse({
      routeMode: "free-finish",
      optimizationMode: "max",
      start: point(0),
      destinations: Array.from({ length: 15 }, (_, index) => point(index + 1)),
    });
    const invalid = optimizeRouteRequestSchema.safeParse({
      routeMode: "free-finish",
      optimizationMode: "max",
      start: point(0),
      destinations: Array.from({ length: 16 }, (_, index) => point(index + 1)),
    });
    expect(valid.success).toBe(true);
    expect(invalid.success).toBe(false);
  });

  it("требует отдельный fixedFinish для фиксированного режима", () => {
    const result = optimizeRouteRequestSchema.safeParse({
      routeMode: "fixed-finish",
      optimizationMode: "max",
      start: point(0),
      destinations: [point(1), point(2)],
    });
    expect(result.success).toBe(false);
  });
});
