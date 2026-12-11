import { describe, expect, it, vi } from "vitest";
import type { OfflineMapMetadata, OfflineMapRegion } from "@/domain/offline-map/types";
import { installOfflineMapTransactionally } from "./install-offline-map";

const region: OfflineMapRegion = {
  id: "kz-almaty", country: "KZ", name: "Алматы", version: "2026.08",
  url: "/almaty-08.pmtiles", fileName: "almaty-08.pmtiles", sizeBytes: 100,
  bounds: [76, 43, 77, 44], minZoom: 0, maxZoom: 15, available: true,
};
const previous: OfflineMapMetadata = {
  regionId: region.id, regionName: region.name, version: "2026.07",
  fileName: "almaty-07.pmtiles", sizeBytes: 90, status: "installed",
  bounds: region.bounds, updatedAt: "2026-07-01T00:00:00.000Z",
};

describe("transactional offline map install", () => {
  it("activates a validated update before removing the previous version", async () => {
    let metadata: OfflineMapMetadata | null = previous;
    const calls: string[] = [];
    const controller = new AbortController();
    const result = await installOfflineMapTransactionally({
      region,
      metadataRepository: {
        getAll: async () => metadata ? [metadata] : [], get: async () => metadata,
        save: async (value) => { metadata = value; calls.push(`save:${value.version}:${value.status}`); },
        delete: async () => undefined,
      },
      storage: {
        download: async (_region, _signal, _progress, name) => { calls.push(`download:${name}`); return { downloadedBytes: 100, expiresAt: "2026-09-01T00:00:00.000Z" }; },
        ensureCapacity: async (bytes) => { calls.push(`capacity:${bytes}`); },
        copyFile: async (from, to, signal) => { calls.push(`copy:${from}:${to}:${signal === controller.signal}`); },
        remove: async (name) => { calls.push(`remove:${name}`); },
      },
      validate: async (name) => { calls.push(`validate:${name}`); },
      signal: controller.signal,
      onProgress: () => undefined,
    });
    expect(result).toMatchObject({ version: "2026.08", status: "installed" });
    expect(result.expiresAt).toBe("2026-09-01T00:00:00.000Z");
    expect(calls.indexOf("save:2026.08:installed")).toBeLessThan(calls.indexOf("remove:almaty-07.pmtiles"));
    expect(calls).toContain("validate:almaty-08.pmtiles.partial");
    expect(calls).toContain("validate:almaty-08.pmtiles");
    expect(calls.indexOf("capacity:100")).toBeLessThan(calls.indexOf("copy:almaty-08.pmtiles.partial:almaty-08.pmtiles:true"));
  });

  it("retains the previous working version when validation fails", async () => {
    let metadata: OfflineMapMetadata | null = previous;
    const remove = vi.fn(async () => undefined);
    const events: string[] = [];
    await expect(installOfflineMapTransactionally({
      region,
      metadataRepository: {
        getAll: async () => metadata ? [metadata] : [], get: async () => metadata,
        save: async (value) => { metadata = value; }, delete: async () => undefined,
      },
      storage: { download: async () => ({ downloadedBytes: 100 }), ensureCapacity: async () => undefined, copyFile: async () => undefined, remove },
      validate: async () => { throw new Error("corrupt"); },
      signal: new AbortController().signal,
      onProgress: () => undefined,
      onEvent: (event) => events.push(event),
    })).rejects.toThrow("corrupt");
    expect(metadata).toEqual(previous);
    expect(remove).not.toHaveBeenCalledWith(previous.fileName);
    expect(remove).toHaveBeenCalledWith(region.fileName);
    expect(events).toContain("offline_map_previous_version_retained");
  });

  it("never overwrites the active archive when a manifest reuses its file name", async () => {
    const sameNamePrevious = { ...previous, fileName: region.fileName };
    let metadata: OfflineMapMetadata | null = sameNamePrevious;
    const copied: string[] = [];
    const removed: string[] = [];
    await expect(installOfflineMapTransactionally({
      region,
      metadataRepository: {
        getAll: async () => metadata ? [metadata] : [], get: async () => metadata,
        save: async (value) => { metadata = value; }, delete: async () => undefined,
      },
      storage: {
        download: async () => ({ downloadedBytes: 100 }),
        ensureCapacity: async () => undefined,
        copyFile: async (_from, to) => { copied.push(to); },
        remove: async (name) => { removed.push(name); },
      },
      validate: async (name) => {
        if (!name.endsWith(".partial")) throw new Error("new final is corrupt");
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    })).rejects.toThrow("new final is corrupt");
    expect(copied).toEqual(["almaty-08-2026.08.pmtiles"]);
    expect(removed).not.toContain(sameNamePrevious.fileName);
    expect(metadata).toEqual(sameNamePrevious);
  });

  it("stops before final copy when the repeated capacity check fails", async () => {
    let metadata: OfflineMapMetadata | null = previous;
    const copyFile = vi.fn(async () => undefined);
    const remove = vi.fn(async () => undefined);
    await expect(installOfflineMapTransactionally({
      region,
      metadataRepository: {
        getAll: async () => metadata ? [metadata] : [], get: async () => metadata,
        save: async (value) => { metadata = value; }, delete: async () => undefined,
      },
      storage: {
        download: async () => ({ downloadedBytes: 100 }),
        ensureCapacity: async () => { throw new Error("no space for final"); },
        copyFile,
        remove,
      },
      validate: async () => undefined,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    })).rejects.toThrow("no space for final");
    expect(copyFile).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("almaty-08.pmtiles.partial");
    expect(metadata).toEqual(previous);
  });
});
