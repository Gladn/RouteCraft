import { describe, expect, it } from "vitest";
import { nextLegFocusCoordinates, remainingActiveLegGeometry, routeGeometryAfterLeg } from "./active-leg";
import type { RouteLeg } from "../route-legs";

const leg: RouteLeg = {
  id: "leg-1",
  fromStopId: "source",
  toStopId: "one",
  geometry: { type: "LineString", coordinates: [[76.8, 43.2], [76.81, 43.21], [76.82, 43.22]] },
  distanceMeters: 3_000,
  durationSeconds: 300,
};

describe("active leg focus", () => {
  it("shows the full real leg when GPS is unavailable", () => {
    expect(remainingActiveLegGeometry(leg, undefined, false)).toEqual(leg.geometry.coordinates);
  });

  it("clips a valid GPS position without adding future legs", () => {
    const remaining = remainingActiveLegGeometry(leg, {
      lon: 76.81,
      lat: 43.21,
      accuracyMeters: 8,
      recordedAt: new Date().toISOString(),
    }, true);
    expect(remaining[0][0]).toBeCloseTo(76.81);
    expect(remaining.at(-1)).toEqual([76.82, 43.22]);
    expect(remaining).not.toContainEqual([77, 44]);
  });

  it("includes the next stop and live GPS in viewport coordinates", () => {
    const coordinates = nextLegFocusCoordinates({
      geometry: leg.geometry.coordinates,
      nextStop: { lon: 76.82, lat: 43.22 },
      gps: { lon: 76.805, lat: 43.205 },
    });
    expect(coordinates).toContainEqual([76.82, 43.22]);
    expect(coordinates).toContainEqual([76.805, 43.205]);
  });

  it("keeps only later legs in the faded future route", () => {
    const second: RouteLeg = {
      ...leg,
      id: "leg-2",
      fromStopId: "one",
      toStopId: "two",
      geometry: { type: "LineString", coordinates: [[76.82, 43.22], [77, 44]] },
    };
    const third: RouteLeg = {
      ...leg,
      id: "leg-3",
      fromStopId: "two",
      toStopId: "three",
      geometry: { type: "LineString", coordinates: [[77, 44], [78, 45]] },
    };

    expect(routeGeometryAfterLeg([leg, second, third], "leg-1")).toEqual([
      [76.82, 43.22],
      [77, 44],
      [78, 45],
    ]);
    expect(routeGeometryAfterLeg([leg, second, third], "leg-2")).toEqual([[77, 44], [78, 45]]);
  });
});
