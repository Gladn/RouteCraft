import { describe, expect, it } from "vitest";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { RouteFormPoint } from "../route-planner.types";
import { buildRouteExportRows, createRouteCsv, formatRouteAsText } from "./route-export";

const points: RouteFormPoint[] = [
  { id: "s", inputValue: "Старт", displayName: "Старт", coordinates: { lat: 1, lon: 1 } },
  { id: "a", inputValue: "Склад", displayName: "Склад", originalAddress: "Абая 25", coordinates: { lat: 2, lon: 2 }, metadata: { phone: "+07001", comment: "Позвонить" }, serviceDurationMinutes: 10 },
  { id: "b", inputValue: "Достык 48", displayName: "Достык 48", coordinates: { lat: 3, lon: 3 } },
];

const result = {
  currentOrder: [0, 1, 2],
  current: null,
  optimized: { orderedPointIndexes: [0, 2, 1], durationSeconds: 100, distanceMeters: 200, optimizationMode: "balanced", algorithm: "road-matrix-multistart-2opt", optimalityStatus: "approximate", calculationTimeMs: 1 },
  currentGeometry: null,
  optimizedGeometry: { coordinates: [], durationSeconds: 100, distanceMeters: 200 },
  pointCount: 2,
} satisfies RoutePlanningResult;

describe("route export", () => {
  it("builds ordered rows without invented values", () => {
    const rows = buildRouteExportRows(points, result);
    expect(rows.map((row) => row.address)).toEqual(["Достык 48", "Абая 25"]);
    expect(rows[0].phone).toBe("");
    expect(rows[1]).toMatchObject({ name: "Склад", address: "Абая 25", phone: "+07001", serviceDurationMinutes: 10 });
  });

  it("creates Excel-compatible CSV", () => {
    const csv = createRouteCsv(buildRouteExportRows(points, result));
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Порядковый номер");
    expect(csv).toContain("+07001");
  });

  it("formats text copy in optimized order", () => {
    expect(formatRouteAsText(points, result)).toBe("1. Достык 48\n2. Склад — Абая 25");
  });
});
