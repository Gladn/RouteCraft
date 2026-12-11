import { describe, expect, it } from "vitest";
import { plannerCameraOrientation, routeBearingDegrees } from "./planner-map-camera";

describe("planner map camera", () => {
  it("uses top-down north-up camera in normal mode", () => {
    expect(plannerCameraOrientation("default", "overview", [[76.9, 43.2], [77, 43.3]])).toEqual({ pitch: 0, bearing: 0 });
  });

  it("tilts and follows the visible route direction in driver mode", () => {
    const orientation = plannerCameraOrientation("driver", "next-leg", [[76.9, 43.2], [77, 43.3]]);
    expect(orientation.pitch).toBe(42);
    expect(orientation.bearing).toBeGreaterThan(30);
    expect(orientation.bearing).toBeLessThan(60);
    expect(routeBearingDegrees([[76.9, 43.2], [76.9, 43.3]])).toBeCloseTo(0);
  });

  it("keeps the complete overview north-up while tilting it", () => {
    expect(plannerCameraOrientation("driver", "overview", [[76.9, 43.2], [77, 43.3]])).toEqual({ pitch: 42, bearing: 0 });
  });

  it("keeps stop detail top-down so house numbers remain readable", () => {
    expect(plannerCameraOrientation("driver", "stop-detail", [[76.9, 43.2], [77, 43.3]])).toEqual({ pitch: 0, bearing: 0 });
  });
});
