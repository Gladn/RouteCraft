import { describe, expect, it } from "vitest";
import { parseRoutePlannerSnapshot } from "./route-planner-storage";

const point = (id: string) => ({
  id,
  inputValue: id,
  displayName: id,
  coordinates: { lat: 43.2, lon: 76.9 },
});

describe("route planner storage", () => {
  it("восстанавливает корректный снимок планировщика", () => {
    const parsed = parseRoutePlannerSnapshot({
      version: 1,
      savedAt: 1,
      start: point("start"),
      stops: [point("one"), point("two")],
      routeMode: "free-finish",
      optimizationMode: "balanced",
      result: null,
    });

    expect(parsed?.stops).toHaveLength(2);
    expect(parsed?.optimizationMode).toBe("balanced");
  });

  it("переводит старый MAX-маршрут длиннее 15 точек в BALANCED", () => {
    const parsed = parseRoutePlannerSnapshot({
      version: 1,
      savedAt: 1,
      start: point("start"),
      stops: Array.from({ length: 16 }, (_, index) => point(String(index))),
      routeMode: "free-finish",
      optimizationMode: "max",
      result: null,
    });

    expect(parsed?.optimizationMode).toBe("balanced");
  });

  it("игнорирует поврежденные данные", () => {
    expect(parseRoutePlannerSnapshot({ version: 1, stops: [] })).toBeNull();
  });
});
