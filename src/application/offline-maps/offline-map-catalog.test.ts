import { describe, expect, it, vi } from "vitest";
import type { OfflineMapMetadata } from "@/domain/offline-map/types";
import {
  mapArchiveIdentityKey,
  resolveOfflineMapArchive,
  restoreOfflineMapCatalog,
} from "./offline-map-catalog";

const installed: OfflineMapMetadata = {
  regionId: "kz-almaty",
  regionName: "Алматы",
  country: "KZ",
  version: "2026-07",
  fileName: "kz-almaty.pmtiles",
  sizeBytes: 128,
  installedAt: "2026-07-15T10:00:00.000Z",
  updatedAt: "2026-07-15T10:00:00.000Z",
  status: "installed",
  bounds: [76.7, 43.1, 77.2, 43.4],
  minZoom: 0,
  maxZoom: 15,
};

describe("offline map catalog restore", () => {
  it("restores and resolves an installed OPFS archive when the manifest is unavailable", async () => {
    const save = vi.fn();
    const events: string[] = [];
    const storage = { hasFile: vi.fn().mockResolvedValue(true) };
    const catalog = await restoreOfflineMapCatalog({
      metadataRepository: {
        getAll: async () => [installed],
        get: async () => installed,
        save,
        delete: async () => undefined,
      },
      storage,
      loadManifest: async () => { throw new TypeError("Failed to fetch"); },
      onEvent: (event) => events.push(event),
    });

    expect(catalog.regions).toEqual([
      expect.objectContaining({ id: "kz-almaty", name: "Алматы" }),
    ]);
    expect(events).toContain("offline_map_local_restored");
    expect(events).toContain("offline_manifest_unavailable");

    const localSource = {
      getKey: () => "opfs://routecraft/maps/kz-almaty.pmtiles",
      getProtocolUrl: async () => "pmtiles://opfs://routecraft/maps/kz-almaty.pmtiles",
    };
    const resolved = await resolveOfflineMapArchive({
      geometry: [[76.9, 43.2], [77, 43.25]],
      regions: catalog.regions,
      metadata: catalog.metadata,
      storage,
      archiveSource: {
        resolve: vi.fn().mockResolvedValue(localSource),
      },
      online: false,
    });

    expect(resolved.mode).toBe("local");
    expect(resolved.source?.getKey()).toContain("opfs://");
    expect(resolved.region?.name).toBe("Алматы");
  });

  it("marks metadata as failed when the OPFS archive disappeared", async () => {
    const save = vi.fn();
    const result = await restoreOfflineMapCatalog({
      metadataRepository: {
        getAll: async () => [installed],
        get: async () => installed,
        save,
        delete: async () => undefined,
      },
      storage: { hasFile: async () => false },
      loadManifest: async () => ({ regions: [] }),
    });

    expect(result.regions).toEqual([]);
    expect(result.metadata[0].status).toBe("failed");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });

  it("changes source identity when a region version changes without changing region id", () => {
    expect(mapArchiveIdentityKey({ mode: "local", regionId: "kz-almaty", version: "2026.07", fileName: "07.pmtiles", sourceKey: "opfs://07" }))
      .not.toBe(mapArchiveIdentityKey({ mode: "local", regionId: "kz-almaty", version: "2026.08", fileName: "08.pmtiles", sourceKey: "opfs://08" }));
  });

  it("marks a corrupted local archive and uses a remote fallback while online", async () => {
    const save = vi.fn();
    const events: string[] = [];
    const local = { getKey: () => "opfs://broken", getProtocolUrl: async () => "", validate: async () => { throw new Error("broken header"); } };
    const remote = { getKey: () => "https://maps.test/almaty.pmtiles", getProtocolUrl: async () => "", validate: async () => undefined };
    const resolve = vi.fn()
      .mockResolvedValueOnce(local)
      .mockResolvedValueOnce(remote);
    const result = await resolveOfflineMapArchive({
      geometry: [[76.9, 43.2]],
      regions: [{ id: "kz-almaty", country: "KZ", name: "Алматы", version: "2026.08", url: "https://maps.test/almaty.pmtiles", fileName: "08.pmtiles", sizeBytes: 200, bounds: installed.bounds, minZoom: 0, maxZoom: 15, available: true }],
      metadata: [installed],
      metadataRepository: { getAll: async () => [installed], get: async () => installed, save, delete: async () => undefined },
      storage: { hasFile: async () => true },
      archiveSource: { resolve },
      online: true,
      onEvent: (event) => events.push(event),
    });
    expect(result).toMatchObject({ mode: "remote", availability: "remote-ready", fallbackReason: "local-corrupted" });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ status: "corrupted" }));
    expect(events).toEqual(expect.arrayContaining(["offline_map_local_corrupted", "offline_map_remote_fallback_used"]));
  });

  it("uses the global remote archive online outside configured regions", async () => {
    const remote = {
      getKey: () => "https://maps.test/global.pmtiles",
      getProtocolUrl: async () => "pmtiles://https://maps.test/global.pmtiles",
      validate: async () => undefined,
    };
    const resolve = vi.fn().mockResolvedValue(remote);
    const result = await resolveOfflineMapArchive({
      geometry: [[56.04, 54.74], [82.92, 55.03]],
      regions: [],
      metadata: [],
      storage: { hasFile: async () => false },
      archiveSource: { resolve },
      online: true,
    });

    expect(resolve).toHaveBeenCalledWith({ remoteUrl: undefined, online: true });
    expect(result).toMatchObject({
      mode: "remote",
      region: null,
      availability: "remote-ready",
      identity: { regionId: "global", sourceKey: "https://maps.test/global.pmtiles" },
    });
  });

  it("keeps the route-only fallback outside configured regions when offline", async () => {
    const resolve = vi.fn();
    const result = await resolveOfflineMapArchive({
      geometry: [[56.04, 54.74]],
      regions: [],
      metadata: [],
      storage: { hasFile: async () => false },
      archiveSource: { resolve },
      online: false,
    });

    expect(resolve).not.toHaveBeenCalled();
    expect(result).toMatchObject({ mode: "none", region: null, availability: "no-offline-coverage" });
  });

  it("prefers local coverage while online", async () => {
    const local = { getKey: () => "opfs://local", getProtocolUrl: async () => "pmtiles://opfs://local", validate: async () => undefined };
    const resolve = vi.fn().mockResolvedValue(local);
    const result = await resolveOfflineMapArchive({
      geometry: [[76.9, 43.2]],
      regions: [],
      metadata: [installed],
      storage: { hasFile: async () => true },
      archiveSource: { resolve },
      online: true,
    });
    expect(result).toMatchObject({ mode: "local", availability: "local-ready" });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("selects the explicitly requested current-leg package", async () => {
    const nextPackage = { ...installed, regionId: "segment-next", fileName: "next.pmtiles", routeId: "trip", toStopId: "next" };
    const local = { getKey: () => "opfs://next", getProtocolUrl: async () => "pmtiles://opfs://next", validate: async () => undefined };
    const resolve = vi.fn().mockResolvedValue(local);
    const result = await resolveOfflineMapArchive({
      geometry: [[76.9, 43.2]],
      regions: [],
      metadata: [installed, nextPackage],
      preferredRegionId: "segment-next",
      storage: { hasFile: async (fileName: string) => fileName === "next.pmtiles" },
      archiveSource: { resolve },
      online: false,
    });
    expect(result).toMatchObject({ mode: "local", identity: { regionId: "segment-next", fileName: "next.pmtiles" } });
  });

  it("uses zoom-tier coverage instead of broad merged archive bounds", async () => {
    const coverage = (stopDetailBounds: OfflineMapMetadata["bounds"]) => ({
      overview: { bounds: [76, 42, 78, 44] as OfflineMapMetadata["bounds"], minZoom: 5, maxZoom: 9 },
      corridor: { bounds: [76.7, 43.1, 77.2, 43.4] as OfflineMapMetadata["bounds"], minZoom: 10, maxZoom: 13 },
      stops: { bounds: stopDetailBounds, minZoom: 14, maxZoom: 16 },
      stopDetail: { bounds: stopDetailBounds, minZoom: 17, maxZoom: 18 },
    });
    const first = { ...installed, regionId: "segment-one", fileName: "one.pmtiles", bounds: [76, 42, 78, 44] as OfflineMapMetadata["bounds"], coverage: coverage([76.79, 43.19, 76.81, 43.21]) };
    const second = { ...installed, regionId: "segment-two", fileName: "two.pmtiles", bounds: [76, 42, 78, 44] as OfflineMapMetadata["bounds"], coverage: coverage([76.99, 43.29, 77.01, 43.31]) };
    const resolve = vi.fn().mockImplementation(({ localFileName }: { localFileName?: string }) => Promise.resolve({
      getKey: () => `opfs://${localFileName}`,
      getProtocolUrl: async () => `pmtiles://opfs://${localFileName}`,
      validate: async () => undefined,
    }));
    const result = await resolveOfflineMapArchive({
      geometry: [[77, 43.3]],
      zoom: 18,
      regions: [],
      metadata: [first, second],
      storage: { hasFile: async () => true },
      archiveSource: { resolve },
      online: false,
    });
    expect(result).toMatchObject({ mode: "local", identity: { regionId: "segment-two", fileName: "two.pmtiles" } });
  });

  it("does not treat the gap between disjoint stop zones as high-zoom coverage", async () => {
    const routePackage: OfflineMapMetadata = {
      ...installed,
      regionId: "long-segment",
      routeId: "trip",
      bounds: [71, 43, 77, 52],
      coverage: {
        overview: { bounds: [71, 43, 77, 52], minZoom: 5, maxZoom: 9 },
        corridor: { bounds: [71, 43, 77, 52], minZoom: 10, maxZoom: 13 },
        stops: { bounds: [71, 43, 77, 52], zones: [[76.8, 43.1, 77, 43.3], [71.3, 51, 71.5, 51.2]], minZoom: 14, maxZoom: 16 },
        stopDetail: { bounds: [71, 43, 77, 52], zones: [[76.87, 43.22, 76.9, 43.25], [71.41, 51.11, 71.45, 51.14]], minZoom: 17, maxZoom: 18 },
      },
    };
    const result = await resolveOfflineMapArchive({
      geometry: [[74, 47]],
      zoom: 18,
      regions: [],
      metadata: [routePackage],
      storage: { hasFile: async () => true },
      archiveSource: { resolve: vi.fn() },
      online: false,
    });
    expect(result).toMatchObject({ mode: "none", region: null, availability: "no-offline-coverage" });
  });

  it("uses remote when local metadata exists but the file is missing online", async () => {
    const remote = { getKey: () => "https://maps.test/global.pmtiles", getProtocolUrl: async () => "pmtiles://remote", validate: async () => undefined };
    const result = await resolveOfflineMapArchive({
      geometry: [[76.9, 43.2]],
      regions: [],
      metadata: [installed],
      storage: { hasFile: async () => false },
      archiveSource: { resolve: vi.fn().mockResolvedValue(remote) },
      online: true,
    });
    expect(result).toMatchObject({ mode: "remote", availability: "remote-ready", fallbackReason: "local-missing" });
  });

  it("returns no basemap when a local file is missing offline", async () => {
    const result = await resolveOfflineMapArchive({
      geometry: [[76.9, 43.2]],
      regions: [],
      metadata: [installed],
      storage: { hasFile: async () => false },
      archiveSource: { resolve: vi.fn() },
      online: false,
    });
    expect(result).toMatchObject({ mode: "none", availability: "local-missing" });
  });

  it("switches to global remote outside installed bounds while online", async () => {
    const remote = { getKey: () => "https://maps.test/global.pmtiles", getProtocolUrl: async () => "pmtiles://remote", validate: async () => undefined };
    const result = await resolveOfflineMapArchive({
      geometry: [[55.96, 54.74]],
      regions: [],
      metadata: [installed],
      storage: { hasFile: async () => true },
      archiveSource: { resolve: vi.fn().mockResolvedValue(remote) },
      online: true,
    });
    expect(result).toMatchObject({ mode: "remote", region: null, identity: { regionId: "global" } });
  });

  it("reports no offline coverage outside installed bounds while offline", async () => {
    const result = await resolveOfflineMapArchive({
      geometry: [[55.96, 54.74]],
      regions: [],
      metadata: [installed],
      storage: { hasFile: async () => true },
      archiveSource: { resolve: vi.fn() },
      online: false,
    });
    expect(result).toMatchObject({ mode: "none", region: null, availability: "no-offline-coverage" });
  });
});
