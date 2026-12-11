"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  SERVICE_STATUS_EVENT,
  type ServiceStatusDetail,
} from "@/infrastructure/connectivity/connection-events";
import { trackClientEvent } from "@/infrastructure/observability/client-events";

export type ConnectionState = "online" | "degraded" | "offline";

type ConnectionContextValue = {
  state: ConnectionState;
  checkedAt: number | null;
  refresh: () => Promise<ConnectionState>;
};

const ConnectionContext = createContext<ConnectionContextValue | null>(null);
const PROBE_INTERVAL_MS = 30_000;
const PROBE_TIMEOUT_MS = 5_000;

export async function probeConnection(signal?: AbortSignal): Promise<ConnectionState> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch("/api/health?deep=1", {
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return "degraded";
    const body = await response.json() as { status?: string; dependencies?: Record<string, boolean> };
    if (body.status !== "ok") return "degraded";
    return body.dependencies && Object.values(body.dependencies).some((value) => !value)
      ? "degraded"
      : "online";
  } catch {
    return typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "degraded";
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export function ConnectionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<ConnectionState>(() => (
    typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "degraded"
  ));
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const stateRef = useRef(state);
  const reportedState = useRef<ConnectionState | null>(null);

  const applyState = useCallback((next: ConnectionState) => {
    if (reportedState.current !== next) trackClientEvent(`app_${next}`);
    reportedState.current = next;
    stateRef.current = next;
    setState(next);
    setCheckedAt(Date.now());
  }, []);

  const refresh = useCallback(async () => {
    const next = await probeConnection();
    applyState(next);
    return next;
  }, [applyState]);

  useEffect(() => {
    const controller = new AbortController();
    void probeConnection(controller.signal).then(applyState);
    const interval = window.setInterval(() => void refresh(), PROBE_INTERVAL_MS);
    const onOffline = () => applyState("offline");
    const onOnline = () => void refresh();
    const onServiceStatus = (event: Event) => {
      const detail = (event as CustomEvent<ServiceStatusDetail>).detail;
      if (!detail.available && stateRef.current !== "offline") applyState("degraded");
      if (detail.available && stateRef.current === "degraded") void refresh();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener(SERVICE_STATUS_EVENT, onServiceStatus);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener(SERVICE_STATUS_EVENT, onServiceStatus);
    };
  }, [applyState, refresh]);

  const value = useMemo(() => ({ state, checkedAt, refresh }), [checkedAt, refresh, state]);
  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnectionStatus(): ConnectionContextValue {
  const value = useContext(ConnectionContext);
  if (!value) throw new Error("useConnectionStatus requires ConnectionProvider");
  return value;
}
