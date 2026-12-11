import { describe, expect, it } from "vitest";
import { buildRouteLegs, splitRouteIntoLegCoordinates } from "./route-legs";

describe("route legs", () => {
  it("splits real route geometry forward at ordered stops", () => {
    const route: [number, number][] = [[1, 1], [2, 2], [3, 3], [2, 2], [4, 4]];
    expect(splitRouteIntoLegCoordinates(route, [route[0], route[2], route[3], route[4]])).toEqual([
      route.slice(0, 3), route.slice(2, 4), route.slice(3),
    ]);
  });

  it("builds one persisted leg per stop without straight-line replacement", () => {
    const route: [number, number][] = [[76.8, 43.2], [76.81, 43.205], [76.82, 43.21], [76.83, 43.22]];
    const legs = buildRouteLegs({
      route,
      start: { id: "source", coordinates: { lon: 76.8, lat: 43.2 } },
      stops: [
        { id: "one", coordinates: { lon: 76.82, lat: 43.21 } },
        { id: "two", coordinates: { lon: 76.83, lat: 43.22 } },
      ],
      distanceMeters: 4_000,
      durationSeconds: 600,
    });
    expect(legs).toHaveLength(2);
    expect(legs[0].geometry.coordinates).toEqual(route.slice(0, 3));
    expect(legs[1]).toMatchObject({ fromStopId: "one", toStopId: "two" });
    expect(legs.reduce((total, leg) => total + leg.distanceMeters, 0)).toBeCloseTo(4_000);
  });

  it("keeps navigation instructions inside their corresponding leg", () => {
    const legs = buildRouteLegs({
      route: [[0, 0], [1, 1], [2, 2]],
      start: { id: "source", coordinates: { lon: 0, lat: 0 } },
      stops: [
        { id: "one", coordinates: { lon: 1, lat: 1 } },
        { id: "two", coordinates: { lon: 2, lat: 2 } },
      ],
      distanceMeters: 200,
      durationSeconds: 20,
      navigationSteps: [
        { distanceMeters: 100, durationSeconds: 10, name: "A", maneuver: { type: "arrive", location: [1, 1] } },
        { distanceMeters: 100, durationSeconds: 10, name: "B", maneuver: { type: "arrive", location: [2, 2] } },
      ],
    });
    expect(legs.map((leg) => leg.navigationSteps?.[0]?.name)).toEqual(["A", "B"]);
  });
});
