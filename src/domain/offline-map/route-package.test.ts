import { describe, expect, it } from "vitest";
import type { OfflineRouteSegmentPackage } from "./route-package";
import { readyOfflineRouteSegments } from "./route-package";

describe("partial offline route packages", () => {
  it("exposes ready segments from an incomplete job for immediate installation", () => {
    const packages = [
      { packageId: "one", status: "ready" },
      { packageId: "two", status: "ready" },
      { packageId: "three", status: "failed" },
    ] as OfflineRouteSegmentPackage[];
    expect(readyOfflineRouteSegments(packages).map((segment) => segment.packageId)).toEqual(["one", "two"]);
  });
});
