import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelOfflineRouteMapJob, createOfflineRouteMapJob, deleteOfflineRouteMapJob, getOfflineRouteMapJob, OfflineMapRateLimitError } from "./route-map-package-api";

const request = {
  routeId: "trip-1",
  routeRevision: "route-1",
  geometry: { type: "LineString" as const, coordinates: [[76.9, 43.2], [77, 43.3]] as [number, number][] },
  stops: [],
};

afterEach(() => vi.unstubAllGlobals());

describe("route map package API", () => {
  it("returns a useful error instead of exposing JSON.parse for an HTML response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<!doctype html><title>Not found</title>", { status: 404 })));

    await expect(createOfflineRouteMapJob(request)).rejects.toThrow("некорректный ответ (HTTP 404)");
  });

  it("uses the JSON API error when one is available", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Очередь занята" }, { status: 503 })));

    await expect(createOfflineRouteMapJob(request)).rejects.toThrow("Очередь занята");
  });

  it("exposes Retry-After for status polling without turning 429 into a generic failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json(
      { error: "Слишком много запросов. Повторите попытку позже." },
      { status: 429, headers: { "Retry-After": "7" } },
    )));

    const statusRequest = getOfflineRouteMapJob("map-aaaaaaaaaaaaaaaaaaaaaaaa");
    await expect(statusRequest).rejects.toMatchObject({
      name: "OfflineMapRateLimitError",
      retryAfterMs: 7_000,
    });
    await expect(getOfflineRouteMapJob("map-aaaaaaaaaaaaaaaaaaaaaaaa")).rejects.toBeInstanceOf(OfflineMapRateLimitError);
  });

  it("uses a five second polling backoff when Retry-After is missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(
      { error: "Слишком много запросов" },
      { status: 429 },
    )));

    await expect(getOfflineRouteMapJob("map-aaaaaaaaaaaaaaaaaaaaaaaa")).rejects.toMatchObject({ retryAfterMs: 5_000 });
  });

  it("sends DELETE when cancelling server-side preparation", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      packageId: "map-aaaaaaaaaaaaaaaaaaaaaaaa",
      routeId: "trip-1",
      routeRevision: "route-1",
      status: "cancelled",
      stage: "cancelled",
      packages: [],
      createdAt: "2026-07-16T00:00:00.000Z",
      updatedAt: "2026-07-16T00:00:01.000Z",
      expiresAt: "2026-07-30T00:00:00.000Z",
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(cancelOfflineRouteMapJob("map-aaaaaaaaaaaaaaaaaaaaaaaa")).resolves.toMatchObject({ status: "cancelled" });
    expect(fetchMock).toHaveBeenCalledWith("/api/offline-map-packages/map-aaaaaaaaaaaaaaaaaaaaaaaa", expect.objectContaining({ method: "DELETE" }));
  });

  it("uses the same idempotent DELETE endpoint for a ready server package", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ deleted: true, packageId: "map-aaaaaaaaaaaaaaaaaaaaaaaa" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(deleteOfflineRouteMapJob("map-aaaaaaaaaaaaaaaaaaaaaaaa")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith("/api/offline-map-packages/map-aaaaaaaaaaaaaaaaaaaaaaaa", expect.objectContaining({ method: "DELETE" }));
  });
});
