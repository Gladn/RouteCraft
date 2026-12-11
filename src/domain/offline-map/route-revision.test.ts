import { describe, expect, it } from "vitest";
import { routeRevisionFromGeometry } from "./route-revision";

describe("route map revision", () => {
  it("is stable for the same geometry and changes with the road", () => {
    const first: [number, number][] = [[76.8, 43.2], [76.9, 43.3]];
    expect(routeRevisionFromGeometry(first)).toBe(routeRevisionFromGeometry(first));
    expect(routeRevisionFromGeometry(first)).not.toBe(routeRevisionFromGeometry([[76.8, 43.2], [77, 43.3]]));
  });
});
