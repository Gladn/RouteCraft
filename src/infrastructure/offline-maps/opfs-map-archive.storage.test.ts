import { afterEach, describe, expect, it, vi } from "vitest";
import type { OfflineMapRegion } from "@/domain/offline-map/types";
import { OpfsMapArchiveStorage } from "./opfs-map-archive.storage";
import { checkStorageCapacity, requiredInstallationCapacityBytes } from "./storage-capacity";

type StoredFile = { chunks: BlobPart[] };

function createFakeOpfs(onWrite?: (fileName: string) => void) {
  const files = new Map<string, StoredFile>();
  const directory = {
    async getDirectoryHandle() { return directory; },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name)) {
        if (!options?.create) throw new DOMException("Missing", "NotFoundError");
        files.set(name, { chunks: [] });
      }
      return {
        async getFile() { return new File(files.get(name)!.chunks, name); },
        async createWritable() {
          return {
            async write(chunk: BlobPart) { files.get(name)!.chunks.push(chunk); onWrite?.(name); },
            async close() {},
            async abort() {},
          };
        },
      };
    },
    async removeEntry(name: string) {
      if (!files.delete(name)) throw new DOMException("Missing", "NotFoundError");
    },
  };
  return { files, directory };
}

const region: OfflineMapRegion = {
  id: "kz-almaty",
  country: "KZ",
  name: "Алматы",
  version: "1",
  url: "/maps/almaty.pmtiles",
  fileName: "almaty.pmtiles",
  sizeBytes: 4,
  bounds: [76.7, 43.1, 77.2, 43.4],
  minZoom: 0,
  maxZoom: 15,
  available: true,
};

describe("OPFS map downloads", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("streams a successful download and reports progress", async () => {
    const opfs = createFakeOpfs();
    vi.stubGlobal("navigator", { storage: { getDirectory: async () => opfs.directory } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: {
      "Content-Length": "4",
      "X-RouteCraft-Package-Expires-At": "2026-08-15T00:00:00.000Z",
    } })));
    const progress: number[] = [];
    const bytes = await new OpfsMapArchiveStorage().download(region, new AbortController().signal, (value) => progress.push(value.percent));
    expect(bytes).toEqual({ downloadedBytes: 4, expiresAt: "2026-08-15T00:00:00.000Z" });
    expect(progress.at(-1)).toBe(100);
    expect(opfs.files.has(region.fileName)).toBe(true);
  });

  it("removes a partial file after a network error", async () => {
    const opfs = createFakeOpfs();
    vi.stubGlobal("navigator", { storage: { getDirectory: async () => opfs.directory } });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Network failed"); }));
    await expect(new OpfsMapArchiveStorage().download(region, new AbortController().signal, () => {})).rejects.toThrow("Network failed");
    expect(opfs.files.has(region.fileName)).toBe(false);
  });

  it("removes a partial file when the user cancels", async () => {
    const opfs = createFakeOpfs();
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal("navigator", { storage: { getDirectory: async () => opfs.directory } });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return new Response(new Uint8Array([1, 2, 3, 4]));
    }));
    await expect(new OpfsMapArchiveStorage().download(region, controller.signal, () => {})).rejects.toMatchObject({ name: "AbortError" });
    expect(opfs.files.has(region.fileName)).toBe(false);
  });

  it("aborts final copying between chunks and removes the incomplete target", async () => {
    const controller = new AbortController();
    const opfs = createFakeOpfs((fileName) => {
      if (fileName === "final.pmtiles") controller.abort();
    });
    opfs.files.set("source.pmtiles.partial", { chunks: [new Uint8Array(128 * 1024)] });
    vi.stubGlobal("navigator", { storage: { getDirectory: async () => opfs.directory } });

    await expect(new OpfsMapArchiveStorage().copyFile(
      "source.pmtiles.partial",
      "final.pmtiles",
      controller.signal,
    )).rejects.toMatchObject({ name: "AbortError" });
    expect(opfs.files.has("source.pmtiles.partial")).toBe(true);
    expect(opfs.files.has("final.pmtiles")).toBe(false);
  });

  it("rejects a package when storage headroom is insufficient", async () => {
    const capacity = await checkStorageCapacity(requiredInstallationCapacityBytes(100), {
      estimate: async () => ({ quota: 300, usage: 90 }),
      persist: async () => true,
    });
    expect(capacity).toMatchObject({ freeBytes: 210, enough: false, persistent: true });
  });
});
