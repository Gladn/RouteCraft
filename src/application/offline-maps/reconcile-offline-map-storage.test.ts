import { describe, expect, it } from "vitest";
import type { OfflineMapMetadata } from "@/domain/offline-map/types";
import { reconcileOfflineMapStorage } from "./reconcile-offline-map-storage";

const old: OfflineMapMetadata = {
  regionId: "kz-almaty", version: "2026.07", fileName: "almaty-07.pmtiles",
  sizeBytes: 90, status: "installed", bounds: [76, 43, 77, 44],
  updatedAt: "2026-07-01T00:00:00.000Z",
};

function repository(initial: OfflineMapMetadata[]) {
  let values = initial;
  return {
    get values() { return values; },
    getAll: async () => values,
    get: async (id: string) => values.find((value) => value.regionId === id) ?? null,
    save: async (value: OfflineMapMetadata) => { values = [value, ...values.filter((entry) => entry.regionId !== value.regionId)]; },
    delete: async (id: string) => { values = values.filter((entry) => entry.regionId !== id); },
  };
}

describe("ReconcileOfflineMapStorage", () => {
  it("cleans interrupted and orphan partial files while retaining the active version", async () => {
    const repo = repository([{ ...old, pendingInstallation: {
      version: "2026.08", fileName: "almaty-08.pmtiles", partialFileName: "almaty-08.pmtiles.partial",
      sizeBytes: 100, url: "/08", startedAt: "2026-07-01T00:00:00.000Z",
    } }]);
    const removed: string[] = [];
    const result = await reconcileOfflineMapStorage({
      metadataRepository: repo,
      storage: {
        listFiles: async () => [
          { name: old.fileName, size: old.sizeBytes, lastModified: 1 },
          { name: "almaty-08.pmtiles.partial", size: 50, lastModified: 1 },
          { name: "orphan.pmtiles.partial", size: 2, lastModified: 1 },
          { name: "orphan.pmtiles", size: 2, lastModified: 1 },
        ],
        remove: async (name) => { removed.push(name); },
      },
      now: Date.parse("2026-07-16T00:00:00.000Z"),
    });
    expect(result[0]).toMatchObject({ status: "installed", version: "2026.07" });
    expect(result[0].pendingInstallation).toBeUndefined();
    expect(removed).toEqual(expect.arrayContaining(["almaty-08.pmtiles.partial", "orphan.pmtiles.partial", "orphan.pmtiles"]));
    expect(removed).not.toContain(old.fileName);
  });

  it("marks missing metadata and wrong-sized files explicitly", async () => {
    const missing = { ...old, regionId: "missing", fileName: "missing.pmtiles" };
    const wrong = { ...old, regionId: "wrong", fileName: "wrong.pmtiles" };
    const repo = repository([missing, wrong]);
    const result = await reconcileOfflineMapStorage({
      metadataRepository: repo,
      storage: {
        listFiles: async () => [{ name: "wrong.pmtiles", size: 1, lastModified: 1 }],
        remove: async () => undefined,
      },
      now: Date.parse("2026-07-16T00:00:00.000Z"),
    });
    expect(result.find((entry) => entry.regionId === "missing")?.status).toBe("failed");
    expect(result.find((entry) => entry.regionId === "wrong")?.status).toBe("corrupted");
  });

  it("retains both active old and in-progress new files before the TTL", async () => {
    const repo = repository([{ ...old, pendingInstallation: {
      version: "2026.08", fileName: "almaty-08.pmtiles", partialFileName: "almaty-08.pmtiles.partial",
      sizeBytes: 100, url: "/08", startedAt: "2026-07-16T00:00:00.000Z",
    } }]);
    const removed: string[] = [];
    await reconcileOfflineMapStorage({
      metadataRepository: repo,
      storage: {
        listFiles: async () => [
          { name: old.fileName, size: 90, lastModified: 1 },
          { name: "almaty-08.pmtiles.partial", size: 50, lastModified: 1 },
        ],
        remove: async (name) => { removed.push(name); },
      },
      now: Date.parse("2026-07-16T01:00:00.000Z"),
    });
    expect(removed).toEqual([]);
  });
});
