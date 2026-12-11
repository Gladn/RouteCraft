import { describe, expect, it } from "vitest";
import type { OfflineMapMetadata } from "@/domain/offline-map/types";
import { protectedRoutePackageIds, selectRoutePackagesForCleanup } from "./cleanup-route-map-packages";

const entry = (id: string, segmentIndex: number, updatedAt: string, expiresAt?: string): OfflineMapMetadata => ({
  regionId: id, version: "r1", routeRevision: "r1", routeId: "trip", segmentIndex,
  fromStopId: segmentIndex ? `s${segmentIndex}` : "source", toStopId: `s${segmentIndex + 1}`,
  fileName: `${id}.pmtiles`, sizeBytes: 100, updatedAt, expiresAt, status: "installed", bounds: [0, 0, 1, 1],
});

describe("route package cleanup", () => {
  it("never removes current and next active-trip packages", () => {
    const metadata = [
      entry("one", 0, "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
      entry("two", 1, "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
      entry("three", 2, "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
    ];
    const protectedIds = protectedRoutePackageIds(metadata, { id: "trip", currentStopId: "s1" });
    const removed = selectRoutePackagesForCleanup({ metadata, protectedIds, now: Date.parse("2026-03-01T00:00:00Z") });
    expect(protectedIds).toEqual(new Set(["one", "two"]));
    expect(removed.map((item) => item.regionId)).toEqual(["three"]);
  });

  it("evicts least recently used unprotected maps under storage pressure", () => {
    const metadata = [entry("old", 0, "2026-07-01T00:00:00Z"), entry("new", 1, "2026-07-15T00:00:00Z")];
    const removed = selectRoutePackagesForCleanup({ metadata, protectedIds: new Set(), now: Date.parse("2026-07-16T00:00:00Z"), storageUsageBytes: 900, storageQuotaBytes: 1_000 });
    expect(removed[0].regionId).toBe("old");
  });

  it("does not invent a client TTL for legacy metadata without server expiresAt", () => {
    const legacy = entry("legacy", 0, "2025-01-01T00:00:00Z");
    expect(selectRoutePackagesForCleanup({
      metadata: [legacy],
      protectedIds: new Set(),
      now: Date.parse("2026-07-16T00:00:00Z"),
    })).toEqual([]);
  });
});
