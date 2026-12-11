import { trackClientEvent } from "@/infrastructure/observability/client-events";

export type OfflineShellStatus = "checking" | "ready" | "failed" | "unsupported";

export type OfflineShellPreparation = {
  status: OfflineShellStatus;
  chunksReady: boolean;
  assetsReady: boolean;
  buildId?: string;
};

type WorkerReply = {
  ok?: boolean;
  chunksReady?: boolean;
  assetsReady?: boolean;
  buildId?: string;
};

export function serviceWorkerUrl(buildId = process.env.NEXT_PUBLIC_ROUTECRAFT_BUILD_ID ?? "development") {
  return `/sw.js?v=${encodeURIComponent(buildId)}`;
}

export function offlineShellPreparationFromReply(reply: WorkerReply | null): OfflineShellPreparation {
  return {
    status: reply?.ok === true ? "ready" : "failed",
    chunksReady: reply?.chunksReady === true,
    assetsReady: reply?.assetsReady === true,
    buildId: reply?.buildId,
  };
}

async function activeWorker(timeoutMs: number): Promise<ServiceWorker | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
  ]);
  return registration
    ? navigator.serviceWorker.controller ?? registration.active
    : null;
}

async function requestWorkerStatus(
  type: "PRECACHE_TRIP" | "CHECK_TRIP_READY",
  timeoutMs: number,
): Promise<OfflineShellPreparation> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return { status: "unsupported", chunksReady: false, assetsReady: false };
  }
  try {
    const deadline = Date.now() + timeoutMs;
    const worker = await activeWorker(timeoutMs);
    if (!worker) throw new Error("No active service worker");
    const channel = new MessageChannel();
    const reply = await new Promise<WorkerReply | null>((resolve) => {
      const timeout = window.setTimeout(
        () => resolve(null),
        Math.max(1, deadline - Date.now()),
      );
      channel.port1.onmessage = (event: MessageEvent<WorkerReply>) => {
        window.clearTimeout(timeout);
        resolve(event.data);
      };
      worker.postMessage({ type }, [channel.port2]);
    });
    return offlineShellPreparationFromReply(reply);
  } catch {
    return { status: "failed", chunksReady: false, assetsReady: false };
  }
}

export function checkTripOfflineShell(timeoutMs = 3_000): Promise<OfflineShellPreparation> {
  return requestWorkerStatus("CHECK_TRIP_READY", timeoutMs);
}

export async function ensureTripOfflineShell(timeoutMs = 8_000): Promise<OfflineShellPreparation> {
  trackClientEvent("offline_shell_preparation_started");
  const result = await requestWorkerStatus("PRECACHE_TRIP", timeoutMs);
  if (result.status === "ready") {
    trackClientEvent("offline_shell_preparation_completed", {
      chunksReady: result.chunksReady,
      assetsReady: result.assetsReady,
    });
  } else if (result.status === "failed") {
    trackClientEvent("offline_shell_preparation_failed");
    trackClientEvent("pwa_offline_restore_failed", { phase: "trip_precache" });
  }
  return result;
}
