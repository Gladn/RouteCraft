"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  resolveLaneGuidance,
  type LaneGuidanceState,
} from "@/domain/trip/navigation/lane-guidance";
import type { RouteTrackingState } from "@/domain/trip/navigation/route-tracker";
import type { ActiveTrip } from "@/domain/trip/types";
import { trackClientEvent } from "@/infrastructure/observability/client-events";

class LaneGuidanceCursor {
  private value: LaneGuidanceState | null = null;

  resolve(trip: ActiveTrip | null, tracking: RouteTrackingState | null): LaneGuidanceState | null {
    if (!trip) {
      this.value = null;
      return null;
    }
    this.value = resolveLaneGuidance(
      tracking,
      trip.currentLocation,
      trip.rebuildCount,
      this.value?.key.startsWith(`${trip.rebuildCount}:`) ? this.value : null,
    );
    return this.value;
  }
}

export function useLaneGuidance(
  trip: ActiveTrip | null,
  tracking: RouteTrackingState | null,
): LaneGuidanceState | null {
  const [cursor] = useState(() => new LaneGuidanceCursor());
  const reportedStep = useRef<string | null>(null);
  const availableStep = tracking?.nextManeuver?.step;
  const navigationKey = `${trip?.id ?? "none"}:${trip?.rebuildCount ?? 0}`;

  const visible = useMemo(() => cursor.resolve(trip, tracking), [cursor, tracking, trip]);

  useEffect(() => {
    const stepKey = `${navigationKey}:${tracking?.navigationStepIndex ?? "none"}`;
    if (!tracking?.nextManeuver || reportedStep.current === stepKey) return;
    reportedStep.current = stepKey;
    const lanes = availableStep?.lanes;
    if (lanes?.length) {
      trackClientEvent("lane_guidance_available", {
        laneCount: lanes.length,
        validLaneCount: lanes.filter((lane) => lane.isValid).length,
        maneuverType: tracking.nextManeuver.step.maneuver.type,
      });
    } else {
      trackClientEvent("lane_guidance_unavailable", {
        maneuverType: tracking.nextManeuver.step.maneuver.type,
      });
    }
    trackClientEvent("lane_guidance_step_changed", {
      stepIndex: tracking.nextManeuver.stepIndex,
    });
  }, [availableStep, navigationKey, tracking?.navigationStepIndex, tracking?.nextManeuver]);

  const shownKey = useRef<string | null>(null);
  useEffect(() => {
    if (!visible || shownKey.current === visible.key) return;
    shownKey.current = visible.key;
    trackClientEvent("lane_guidance_shown", {
      laneCount: visible.lanes.length,
      validLaneCount: visible.lanes.filter((lane) => lane.isValid).length,
      maneuverType: visible.step.maneuver.type,
    });
  }, [visible]);

  return visible;
}
