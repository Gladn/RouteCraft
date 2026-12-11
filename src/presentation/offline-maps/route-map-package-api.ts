import type { CreateOfflineMapPackageRequest, OfflineMapPackageJob } from "@/domain/offline-map/route-package";

const DEFAULT_RATE_LIMIT_RETRY_MS = 5_000;

function retryAfterMilliseconds(response: Response): number {
  const value = response.headers.get("Retry-After");
  if (!value) return DEFAULT_RATE_LIMIT_RETRY_MS;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : DEFAULT_RATE_LIMIT_RETRY_MS;
}

export class OfflineMapRateLimitError extends Error {
  constructor(message: string, readonly retryAfterMs: number) {
    super(message);
    this.name = "OfflineMapRateLimitError";
  }
}

async function parseJobResponse(response: Response): Promise<OfflineMapPackageJob> {
  const raw = await response.text();
  let body: (OfflineMapPackageJob & { error?: string }) | null = null;
  try {
    body = raw ? JSON.parse(raw) as OfflineMapPackageJob & { error?: string } : null;
  } catch {
    throw new Error(`Сервис офлайн-карт вернул некорректный ответ (HTTP ${response.status}). Обновите приложение и повторите попытку.`);
  }
  if (!body || typeof body !== "object") {
    throw new Error(`Сервис офлайн-карт вернул пустой ответ (HTTP ${response.status}). Повторите попытку позже.`);
  }
  if (response.status === 429) {
    throw new OfflineMapRateLimitError(
      body.error || "Слишком много запросов. Подготовка карты будет продолжена автоматически.",
      retryAfterMilliseconds(response),
    );
  }
  if (!response.ok) throw new Error(body.error || "Сервис подготовки офлайн-карт временно недоступен.");
  return body;
}

export async function createOfflineRouteMapJob(
  request: CreateOfflineMapPackageRequest,
  signal?: AbortSignal,
): Promise<OfflineMapPackageJob> {
  return parseJobResponse(await fetch("/api/offline-map-packages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    cache: "no-store",
    signal,
  }));
}

export async function getOfflineRouteMapJob(packageId: string, signal?: AbortSignal): Promise<OfflineMapPackageJob> {
  return parseJobResponse(await fetch(`/api/offline-map-packages/${encodeURIComponent(packageId)}`, {
    cache: "no-store",
    signal,
  }));
}

export async function cancelOfflineRouteMapJob(packageId: string, signal?: AbortSignal): Promise<OfflineMapPackageJob> {
  return parseJobResponse(await fetch(`/api/offline-map-packages/${encodeURIComponent(packageId)}`, {
    method: "DELETE",
    cache: "no-store",
    signal,
  }));
}

export async function deleteOfflineRouteMapJob(packageId: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`/api/offline-map-packages/${encodeURIComponent(packageId)}`, {
    method: "DELETE",
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || "Не удалось удалить серверный пакет офлайн-карты.");
  }
}
