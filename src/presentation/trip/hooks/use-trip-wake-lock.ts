"use client";

import { useCallback, useEffect, useRef } from "react";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import { tripSettingsRepository } from "@/infrastructure/persistence/indexed-db-trip-settings.repository";
import { browserScreenWakeLock } from "@/infrastructure/wake-lock/browser-screen-wake-lock";
import { WakeLockLifecycle } from "../services/wake-lock-lifecycle";

const REQUEST_COOLDOWN_MS = 1_000;

export function useTripWakeLock(active: boolean): void {
  const activeRef = useRef(active);
  const enabledRef = useRef(false);
  const preferenceLoadedRef = useRef(false);
  const everAcquired = useRef(browserScreenWakeLock.getStatus() === "active");
  const userActivated = useRef(!["idle", "unsupported"].includes(browserScreenWakeLock.getStatus()));
  const lastRequestAt = useRef(0);

  useEffect(() => browserScreenWakeLock.subscribe((nextStatus) => {
    if (nextStatus === "released") trackClientEvent("wake_lock_released", { reason: "system" });
  }), []);

  const acquire = useCallback(async (reason: "initial" | "lifecycle") => {
    if (!activeRef.current || !enabledRef.current || document.visibilityState !== "visible") return;
    if (reason === "lifecycle" && !userActivated.current) return;
    if (browserScreenWakeLock.getStatus() === "active" || browserScreenWakeLock.getStatus() === "requesting") return;
    const now = Date.now();
    const currentStatus = browserScreenWakeLock.getStatus();
    if (
      reason === "lifecycle"
      && (currentStatus === "denied" || currentStatus === "error")
      && now - lastRequestAt.current < REQUEST_COOLDOWN_MS
    ) return;
    lastRequestAt.current = now;
    trackClientEvent("wake_lock_requested", { reason });
    const result = await browserScreenWakeLock.request();
    if (result === "active") {
      trackClientEvent(everAcquired.current ? "wake_lock_reacquired" : "wake_lock_acquired", { reason });
      everAcquired.current = true;
      userActivated.current = true;
    } else if (result === "unsupported") {
      trackClientEvent("wake_lock_unsupported");
    } else if (result === "denied") {
      trackClientEvent("wake_lock_denied", { reason });
    } else if (result === "error") {
      trackClientEvent("wake_lock_error", { reason });
    }
  }, []);

  useEffect(() => {
    activeRef.current = active;
    if (active && preferenceLoadedRef.current && enabledRef.current) void acquire("initial");
  }, [acquire, active]);

  useEffect(() => {
    let current = true;
    void tripSettingsRepository.get().then((settings) => {
      if (!current) return;
      enabledRef.current = settings.keepScreenAwakeDuringTrip;
      preferenceLoadedRef.current = true;
      if (settings.keepScreenAwakeDuringTrip) void acquire("initial");
      else void browserScreenWakeLock.release();
    }).catch(() => {
      if (!current) return;
      enabledRef.current = false;
      preferenceLoadedRef.current = true;
      void browserScreenWakeLock.release();
    });
    return () => { current = false; };
  }, [acquire]);

  useEffect(() => {
    const lifecycle = new WakeLockLifecycle(
      document,
      window,
      () => void acquire("lifecycle"),
    );
    lifecycle.start();
    return () => lifecycle.stop();
  }, [acquire]);

  useEffect(() => {
    if (active) return;
    void browserScreenWakeLock.release();
  }, [active]);

  useEffect(() => () => {
    void browserScreenWakeLock.release();
  }, []);

}
