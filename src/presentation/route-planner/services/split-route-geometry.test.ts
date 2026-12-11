import { describe, expect, it } from "vitest";
import { splitRouteGeometry, type MapPosition } from "./split-route-geometry";

describe("splitRouteGeometry", () => {
  it("splits the route into ordered legs at the nearest waypoint", () => {
    const route: MapPosition[] = [
      [43.20, 76.80],
      [43.21, 76.81],
      [43.22, 76.82],
      [43.23, 76.83],
      [43.24, 76.84],
    ];

    expect(splitRouteGeometry(route, [route[0], route[2], route[4]])).toEqual([
      route.slice(0, 3),
      route.slice(2, 5),
    ]);
  });

  it("keeps searching forward when a route crosses itself", () => {
    const route: MapPosition[] = [
      [0, 0],
      [1, 1],
      [2, 2],
      [1, 1],
      [3, 3],
    ];

    const legs = splitRouteGeometry(route, [route[0], route[2], route[3], route[4]]);

    expect(legs).toEqual([
      route.slice(0, 3),
      route.slice(2, 4),
      route.slice(3, 5),
    ]);
  });

  it("returns the full route when ordered waypoints are unavailable", () => {
    const route: MapPosition[] = [[0, 0], [1, 1]];
    expect(splitRouteGeometry(route, [])).toEqual([route]);
  });
});
