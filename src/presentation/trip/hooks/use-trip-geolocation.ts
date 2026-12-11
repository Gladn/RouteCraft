"use client";

import { useEffect, useRef, useState } from "react";
import type { DriverPosition } from "@/domain/trip/types";
import {
  classifyGeolocationError,
  getInitialGeolocationStatus,
  LIVE_POSITION_MAX_AGE_MS,
  type TripGeolocationStatus,
} from "../services/geolocation-state";

const GPS_EMIT_INTERVAL_MS = 1_000;

export function useTripGeolocation(
  enabled: boolean,
  onPosition: (position: DriverPosition) => void,
): TripGeolocationStatus {
  const [status, setStatus] = useState<TripGeolocationStatus>("idle");
  const lastEmittedAt = useRef(0);
  const staleTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const supported = typeof navigator !== "undefined" && Boolean(navigator.geolocation);
    const statusTimer = window.setTimeout(() => setStatus(getInitialGeolocationStatus(supported)), 0);
    if (!supported) return () => window.clearTimeout(statusTimer);

    let watchId: number | null = null;
    const handlePosition = (position: GeolocationPosition) => {
        const currentTime = Date.now();
        setStatus("active");
        if (staleTimer.current !== null) window.clearTimeout(staleTimer.current);
        staleTimer.current = window.setTimeout(
          () => setStatus("unavailable"),
          LIVE_POSITION_MAX_AGE_MS,
        );
        if (currentTime - lastEmittedAt.current < GPS_EMIT_INTERVAL_MS) return;
        lastEmittedAt.current = currentTime;
        onPosition({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
          headingDegrees: position.coords.heading ?? undefined,
          speedMetersPerSecond: position.coords.speed ?? undefined,
          recordedAt: new Date(position.timestamp || currentTime).toISOString(),
        });
    };
    const handleError = (error: GeolocationPositionError) => {
      setStatus(classifyGeolocationError(error.code));
    };
    const options: PositionOptions = {
        enableHighAccuracy: true,
        maximumAge: 15_000,
        timeout: 12_000,
    };
    const stopWatcher = () => {
      if (watchId === null) return;
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    };
    const startWatcher = () => {
      if (watchId !== null || document.visibilityState !== "visible") return;
      setStatus("requesting");
      navigator.geolocation.getCurrentPosition(handlePosition, handleError, options);
      watchId = navigator.geolocation.watchPosition(handlePosition, handleError, options);
    };
    const handleLifecycle = () => {
      if (document.visibilityState === "visible") startWatcher();
      else stopWatcher();
    };

    startWatcher();
    document.addEventListener("visibilitychange", handleLifecycle);
    window.addEventListener("pageshow", startWatcher);
    window.addEventListener("focus", startWatcher);

    return () => {
      window.clearTimeout(statusTimer);
      if (staleTimer.current !== null) window.clearTimeout(staleTimer.current);
      document.removeEventListener("visibilitychange", handleLifecycle);
      window.removeEventListener("pageshow", startWatcher);
      window.removeEventListener("focus", startWatcher);
      stopWatcher();
    };
  }, [enabled, onPosition]);

  return enabled ? status : "idle";
}
