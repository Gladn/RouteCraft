"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import {
  checkTripOfflineShell,
  ensureTripOfflineShell,
  type OfflineShellPreparation,
  serviceWorkerUrl,
} from "./offline-shell";

type OfflineShellContextValue = OfflineShellPreparation & {
  prepareTrip: () => Promise<OfflineShellPreparation>;
  refresh: () => Promise<OfflineShellPreparation>;
};

const initialStatus: OfflineShellPreparation = {
  status: "checking",
  chunksReady: false,
  assetsReady: false,
};

const OfflineShellContext = createContext<OfflineShellContextValue | null>(null);

export function PwaRuntime({ children }: { children: React.ReactNode }) {
  const [preparation, setPreparation] = useState(initialStatus);

  const refresh = useCallback(async () => {
    const result = await checkTripOfflineShell();
    setPreparation(result);
    return result;
  }, []);

  const prepareTrip = useCallback(async () => {
    setPreparation((current) => ({ ...current, status: "checking" }));
    const result = await ensureTripOfflineShell();
    setPreparation(result);
    return result;
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      const timer = window.setTimeout(() => {
        setPreparation({ status: "unsupported", chunksReady: false, assetsReady: false });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    let registration: ServiceWorkerRegistration | null = null;
    const register = async () => {
      registration = await navigator.serviceWorker.register(serviceWorkerUrl(), {
        scope: "/",
        type: "module",
      });
      if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      registration.addEventListener("updatefound", () => {
        const worker = registration?.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            registration?.waiting?.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });
      await navigator.serviceWorker.ready;
      await refresh();
    };
    void register().catch((error: unknown) => {
      setPreparation({ status: "failed", chunksReady: false, assetsReady: false });
      trackClientEvent("pwa_offline_restore_failed", { phase: "registration" });
      console.warn(JSON.stringify({ event: "service_worker_registration_failed", message: String(error) }));
    });
    const update = () => void registration?.update();
    window.addEventListener("online", update);
    return () => window.removeEventListener("online", update);
  }, [refresh]);

  const value = useMemo(() => ({ ...preparation, prepareTrip, refresh }), [preparation, prepareTrip, refresh]);
  return <OfflineShellContext.Provider value={value}>{children}</OfflineShellContext.Provider>;
}

export function useOfflineShell(): OfflineShellContextValue {
  const value = useContext(OfflineShellContext);
  if (!value) throw new Error("useOfflineShell requires PwaRuntime");
  return value;
}
