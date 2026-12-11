import { describe, expect, it } from "vitest";
import type { RouteNavigationStep } from "@/domain/route/route.types";
import type { DriverPosition } from "../types";
import {
  getLaneGuidanceDistanceThreshold,
  resolveLaneGuidance,
  type LaneGuidanceState,
} from "./lane-guidance";
import type { RouteTrackingState } from "./route-tracker";

const NOW = Date.parse("2026-07-16T10:00:00.000Z");
const laneStep: RouteNavigationStep = {
  id: "turn-1",
  distanceMeters: 500,
  durationSeconds: 30,
  name: "Абая",
  maneuver: { type: "turn", modifier: "right", location: [76.9, 43.2] },
  lanes: [{ indications: ["right"], validity: "valid", isValid: true }],
};

function position(overrides: Partial<DriverPosition> = {}): DriverPosition {
  return { lat: 43.2, lon: 76.9, recordedAt: new Date(NOW).toISOString(), ...overrides };
}

function tracking(distanceMeters: number, step = laneStep, stepIndex = 1): RouteTrackingState {
  return {
    routeOffsetMeters: 100,
    segmentIndex: 2,
    navigationStepIndex: stepIndex,
    snappedLocation: [76.9, 43.2],
    traveledGeometry: [],
    remainingGeometry: [],
    progressRatio: .2,
    distanceFromRouteMeters: 0,
    remainingDistanceMeters: 900,
    remainingDurationSeconds: 100,
    distanceToNextStopMeters: 900,
    durationToNextStopSeconds: 100,
    routeBearingDegrees: 0,
    isOffRoute: false,
    nextManeuver: { step, stepIndex, distanceMeters },
  };
}

describe("lane guidance visibility", () => {
  it("uses a safe city threshold without speed", () => {
    expect(getLaneGuidanceDistanceThreshold(position(), NOW)).toBe(350);
  });

  it("uses the safe threshold for stale, inaccurate or unrealistic GPS", () => {
    expect(getLaneGuidanceDistanceThreshold(position({ speedMetersPerSecond: 40, recordedAt: new Date(NOW - 60_000).toISOString() }), NOW)).toBe(350);
    expect(getLaneGuidanceDistanceThreshold(position({ speedMetersPerSecond: 40, accuracyMeters: 100 }), NOW)).toBe(350);
    expect(getLaneGuidanceDistanceThreshold(position({ speedMetersPerSecond: 100 }), NOW)).toBe(350);
  });

  it("increases the threshold at road speed", () => {
    expect(getLaneGuidanceDistanceThreshold(position({ speedMetersPerSecond: 30, accuracyMeters: 10 }), NOW)).toBe(900);
  });

  it("shows actual lanes near the maneuver", () => {
    expect(resolveLaneGuidance(tracking(300), position(), 0, null, NOW)?.lanes[0].indications).toEqual(["right"]);
  });

  it("does not show lanes too early", () => {
    expect(resolveLaneGuidance(tracking(500), position(), 0, null, NOW)).toBeNull();
  });

  it("keeps an already shown block visible across threshold jitter", () => {
    const shown = resolveLaneGuidance(tracking(340), position(), 0, null, NOW)!;
    expect(resolveLaneGuidance(tracking(370), position(), 0, shown, NOW)).not.toBeNull();
  });

  it("hides old lanes after step change", () => {
    const shown = resolveLaneGuidance(tracking(100), position(), 0, null, NOW)!;
    const nextStep = { ...laneStep, id: "turn-2", lanes: undefined };
    expect(resolveLaneGuidance(tracking(50, nextStep, 2), position(), 0, shown, NOW)).toBeNull();
  });

  it("resets hysteresis after reroute revision", () => {
    const shown = resolveLaneGuidance(tracking(100), position(), 0, null, NOW)!;
    expect(resolveLaneGuidance(tracking(500), position(), 1, shown, NOW)).toBeNull();
  });

  it("suppresses stale lanes after a serious deviation", () => {
    const offRoute = { ...tracking(100), isOffRoute: true };
    expect(resolveLaneGuidance(offRoute, position(), 0, null, NOW)).toBeNull();
  });

  it("is network-independent for a saved navigation step", () => {
    const previous: LaneGuidanceState | null = null;
    expect(resolveLaneGuidance(tracking(100), position(), 0, previous, NOW)?.key).toContain("turn-1");
  });
});
