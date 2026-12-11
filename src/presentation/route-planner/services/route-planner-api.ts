import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { RoutePlanningResult } from "@/application/models/route-planning.models";
import type { OptimizationMode, RouteObjective } from "@/domain/route/optimization/types";
import type { PrecedenceConstraint, RouteStopOptions } from "@/domain/route/stop.types";
import type { GeoPoint, RouteMode } from "@/domain/route/route.types";
import type { RouteGeometryResult } from "@/domain/route/route.types";
import { reportServiceStatus } from "@/infrastructure/connectivity/connection-events";

type ApiErrorBody = {
  error?: string;
  code?: string;
  retryable?: boolean;
  requestId?: string;
};

export class RoutePlannerApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly retryable: boolean,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "RoutePlannerApiError";
  }
}

const inFlightRequests = new Map<string, Promise<unknown>>();

function deduplicateRequest<T>(key: string, request: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const pending = request().finally(() => inFlightRequests.delete(key));
  inFlightRequests.set(key, pending);
  return pending;
}

function linkAbortSignal(controller: AbortController, signal?: AbortSignal): () => void {
  if (!signal) return () => undefined;
  const abort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener("abort", abort, { once: true });
  return () => signal.removeEventListener("abort", abort);
}

async function readApiError(response: Response): Promise<RoutePlannerApiError> {
  try {
    const body = (await response.json()) as ApiErrorBody;
    return new RoutePlannerApiError(
      body.error ?? "Не удалось выполнить запрос.",
      body.code ?? "REQUEST_FAILED",
      response.status,
      body.retryable ?? response.status >= 500,
      body.requestId,
    );
  } catch {
    return new RoutePlannerApiError(
      "Сервер временно недоступен. Введенные адреса сохранены — попробуйте еще раз позже.",
      "INVALID_ERROR_RESPONSE",
      response.status,
      true,
    );
  }
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw await readApiError(response);
  try {
    return await response.json() as T;
  } catch {
    throw new RoutePlannerApiError(
      "Сервер вернул некорректный ответ. Введенные адреса сохранены — обновите страницу и повторите попытку.",
      "INVALID_RESPONSE",
      response.status,
      true,
    );
  }
}

export function toRoutePlannerErrorMessage(error: unknown): string {
  if (error instanceof RoutePlannerApiError) {
    return error.requestId
      ? `${error.message} Код ошибки: ${error.requestId}.`
      : error.message;
  }
  return "Не удалось связаться с сервером RouteCraft. Проверьте интернет-соединение и повторите попытку — введенные адреса сохранены.";
}

export async function searchAddresses(query: string, signal: AbortSignal): Promise<AddressSuggestion[]> {
  try {
    const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`, { signal });
    const result = await readJson<AddressSuggestion[]>(response);
    reportServiceStatus({ service: "geocoding", available: true });
    return result;
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      reportServiceStatus({ service: "geocoding", available: false });
    }
    throw error;
  }
}

export async function reverseGeocode(point: GeoPoint): Promise<AddressSuggestion | null> {
  try {
    const response = await fetch(`/api/reverse-geocode?lat=${point.lat}&lon=${point.lon}`);
    const result = await readJson<AddressSuggestion | null>(response);
    reportServiceStatus({ service: "geocoding", available: true });
    return result;
  } catch (error) {
    reportServiceStatus({ service: "geocoding", available: false });
    throw error;
  }
}

export async function requestOptimizedRoute(
  start: GeoPoint,
  destinations: GeoPoint[],
  routeMode: RouteMode,
  optimizationMode: OptimizationMode,
  objective: RouteObjective = "balanced",
  stops?: RouteStopOptions[],
  precedence: PrecedenceConstraint[] = [],
  plannedStartAt?: string,
  options: { signal?: AbortSignal } = {},
): Promise<RoutePlanningResult> {
  const fixedFinish = routeMode === "fixed-finish" ? destinations.at(-1) : undefined;
  const intermediateDestinations = routeMode === "fixed-finish" ? destinations.slice(0, -1) : destinations;
  const body = JSON.stringify({
    routeMode,
    optimizationMode,
    start,
    destinations: intermediateDestinations,
    fixedFinish,
    objective,
    stops,
    precedence,
    plannedStartAt,
  });
  return deduplicateRequest(`optimize:${body}`, async () => {
    const controller = new AbortController();
    const unlink = linkAbortSignal(controller, options.signal);
    const timeout = window.setTimeout(() => controller.abort(), 45_000);
    try {
    const response = await fetch("/api/optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body,
    });
      const result = await readJson<RoutePlanningResult>(response);
      reportServiceStatus({ service: "routing", available: true });
      return result;
  } catch (error) {
    if (error instanceof RoutePlannerApiError) {
      reportServiceStatus({ service: "routing", available: false });
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new RoutePlannerApiError(
        "Расчет занял слишком много времени. Введенные адреса сохранены — повторите попытку через минуту.",
        "CLIENT_TIMEOUT",
        0,
        true,
      );
    }
      reportServiceStatus({ service: "routing", available: false });
      throw new RoutePlannerApiError(
      "Не удалось связаться с сервером RouteCraft. Проверьте интернет-соединение и повторите попытку — введенные адреса сохранены.",
      "NETWORK_ERROR",
      0,
      true,
    );
  } finally {
    window.clearTimeout(timeout);
      unlink();
  }
  });
}

export async function requestRouteGeometry(
  points: GeoPoint[],
  options: { signal?: AbortSignal } = {},
): Promise<RouteGeometryResult> {
  const body = JSON.stringify(points);
  return deduplicateRequest(`geometry:${body}`, async () => {
    const controller = new AbortController();
    const unlink = linkAbortSignal(controller, options.signal);
    const timeout = window.setTimeout(() => controller.abort(), 25_000);
    try {
    const response = await fetch("/api/route-geometry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body,
    });
      const result = await readJson<RouteGeometryResult>(response);
      reportServiceStatus({ service: "routing", available: true });
      return result;
  } catch (error) {
    if (error instanceof RoutePlannerApiError) {
      reportServiceStatus({ service: "routing", available: false });
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new RoutePlannerApiError("Расчет дороги занял слишком много времени.", "CLIENT_TIMEOUT", 0, true);
    }
      reportServiceStatus({ service: "routing", available: false });
      throw new RoutePlannerApiError("Не удалось получить дорогу до следующей точки.", "NETWORK_ERROR", 0, true);
  } finally {
    window.clearTimeout(timeout);
      unlink();
  }
  });
}
