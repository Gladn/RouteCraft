import type { RouteNavigationLane, RouteNavigationStep } from "@/domain/route/route.types";
import type { DriverPosition } from "../types";
import type { RouteTrackingState } from "./route-tracker";

export const LANE_GUIDANCE_DISTANCE = {
  safeMeters: 350,
  urbanSpeedMetersPerSecond: 13.9,
  urbanMeters: 350,
  highwaySpeedMetersPerSecond: 30,
  highwayMeters: 900,
  maximumGpsAgeMs: 15_000,
  maximumAccuracyMeters: 50,
  maximumPlausibleSpeedMetersPerSecond: 70,
} as const;

export type LaneGuidanceState = {
  key: string;
  stepIndex: number;
  step: RouteNavigationStep;
  lanes: RouteNavigationLane[];
  distanceMeters: number;
  thresholdMeters: number;
};

export function getLaneGuidanceDistanceThreshold(
  position: DriverPosition | undefined,
  now = Date.now(),
): number {
  const speed = position?.speedMetersPerSecond;
  const recordedAt = position ? Date.parse(position.recordedAt) : Number.NaN;
  const trustworthy = typeof speed === "number"
    && speed >= 0
    && speed <= LANE_GUIDANCE_DISTANCE.maximumPlausibleSpeedMetersPerSecond
    && Number.isFinite(recordedAt)
    && Math.abs(now - recordedAt) <= LANE_GUIDANCE_DISTANCE.maximumGpsAgeMs
    && (position?.accuracyMeters ?? 0) <= LANE_GUIDANCE_DISTANCE.maximumAccuracyMeters;
  if (!trustworthy || speed === undefined) return LANE_GUIDANCE_DISTANCE.safeMeters;
  if (speed <= LANE_GUIDANCE_DISTANCE.urbanSpeedMetersPerSecond) {
    return LANE_GUIDANCE_DISTANCE.urbanMeters;
  }
  if (speed >= LANE_GUIDANCE_DISTANCE.highwaySpeedMetersPerSecond) {
    return LANE_GUIDANCE_DISTANCE.highwayMeters;
  }
  const ratio = (speed - LANE_GUIDANCE_DISTANCE.urbanSpeedMetersPerSecond)
    / (LANE_GUIDANCE_DISTANCE.highwaySpeedMetersPerSecond
      - LANE_GUIDANCE_DISTANCE.urbanSpeedMetersPerSecond);
  return Math.round(
    LANE_GUIDANCE_DISTANCE.urbanMeters
      + ratio * (LANE_GUIDANCE_DISTANCE.highwayMeters - LANE_GUIDANCE_DISTANCE.urbanMeters),
  );
}

export function resolveLaneGuidance(
  tracking: RouteTrackingState | null,
  position: DriverPosition | undefined,
  navigationRevision: number,
  previous: LaneGuidanceState | null,
  now = Date.now(),
): LaneGuidanceState | null {
  const maneuver = tracking?.nextManeuver;
  if (!maneuver || tracking?.isOffRoute || !maneuver.step.lanes?.length) return null;
  const lanes = maneuver.step.lanes;
  if (!lanes.some((lane) => lane.indications.length > 0)) return null;
  const key = `${navigationRevision}:${maneuver.stepIndex}:${maneuver.step.id ?? maneuver.step.maneuver.location.join(":")}`;
  const thresholdMeters = getLaneGuidanceDistanceThreshold(position, now);
  if (previous?.key !== key && maneuver.distanceMeters > thresholdMeters) return null;
  return {
    key,
    stepIndex: maneuver.stepIndex,
    step: maneuver.step,
    lanes,
    distanceMeters: maneuver.distanceMeters,
    thresholdMeters,
  };
}
