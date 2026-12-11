import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  acquireUpdaterLock,
  applyRetention,
  assertSufficientDisk,
  assertSufficientMemory,
  atomicWriteManifest,
  cleanupStalePartials,
  discoverProtomapsSource,
  extractRegion,
  parsePmtilesHeaderBytes,
  parseRegionConfig,
  probeSourceWithRetry,
  requiredDiskBytes,
  runProcess,
  runSequentially,
  sha256File,
  updateOneRegion,
  validateHeaderJson,
  validateManifest,
} from "./map-updater.mjs";

const temporaryPaths = [];
async function temporaryDirectory() {
  const path = await mkdtemp(join(tmpdir(), "routecraft-updater-"));
  temporaryPaths.push(path);
  return path;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryPaths.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

const region = {
  id: "kz-almaty",
  country: "KZ",
  name: "Алматы",
  bounds: [76.55, 42.95, 77.35, 43.55],
  minZoom: 0,
  maxZoom: 15,
  enabled: true,
  expectedSizeBytes: 1024,
};

describe("map updater configuration and sequencing", () => {
  it("validates enabled and disabled configured regions", () => {
    const parsed = parseRegionConfig({ regions: [region, { ...region, id: "kz-astana", name: "Астана", enabled: false }] });
    expect(parsed.regions.filter((item) => item.enabled).map((item) => item.id)).toEqual(["kz-almaty"]);
    expect(() => parseRegionConfig({ regions: [{ ...region, bounds: [77, 44, 76, 43] }] })).toThrow(/bounds/);
  });

  it("processes regions strictly sequentially", async () => {
    let active = 0;
    let maximumActive = 0;
    const order = [];
    await runSequentially([1, 2, 3], async (item) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      order.push(item);
      await Promise.resolve();
      active -= 1;
    });
    expect(maximumActive).toBe(1);
    expect(order).toEqual([1, 2, 3]);
  });
});

describe("Protomaps source discovery and remote extraction", () => {
  it("discovers the latest official dated build using only a tiny Range probe", async () => {
    const requests = [];
    const fetchImpl = vi.fn(async (url, init) => {
      requests.push({ url: String(url), range: init.headers.Range });
      const available = String(url).includes("20260715");
      return new Response(null, {
        status: available ? 206 : 404,
        headers: available ? { "Content-Range": "bytes 0-126/1000000000" } : {},
      });
    });
    const source = await discoverProtomapsSource({
      now: new Date("2026-07-16T12:00:00Z"), fetchImpl, maxAttempts: 1, sleepImpl: async () => undefined,
    });
    expect(source).toEqual({ url: "https://build.protomaps.com/20260715.pmtiles", version: "2026.07.15" });
    expect(requests).toEqual([
      { url: "https://build.protomaps.com/20260716.pmtiles", range: "bytes=0-126" },
      { url: "https://build.protomaps.com/20260715.pmtiles", range: "bytes=0-126" },
    ]);
  });

  it("honors source override and requires Range support", async () => {
    const source = await discoverProtomapsSource({
      override: "https://example.test/20260102.pmtiles",
      fetchImpl: async () => new Response(null, { status: 206, headers: { "Content-Range": "bytes 0-126/200" } }),
    });
    expect(source.version).toBe("2026.01.02");
  });

  it("bounds timeout and retry attempts", async () => {
    const fetchImpl = vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    }));
    await expect(probeSourceWithRetry("https://example.test/map.pmtiles", {
      fetchImpl, timeoutMs: 1, maxAttempts: 2, sleepImpl: async () => undefined,
    })).rejects.toThrow(/Timeout/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("terminates a stuck CLI process at the configured timeout", async () => {
    await expect(runProcess(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 25 }))
      .rejects.toThrow(/timeout/);
  });

  it("delegates remote Range extraction to PMTiles CLI without downloading the planet in Node", async () => {
    const calls = [];
    await extractRegion(
      { url: "https://build.protomaps.com/20260715.pmtiles", version: "2026.07.15" },
      region,
      "/tmp/almaty.pmtiles.partial",
      { runProcessImpl: async (command, args) => { calls.push({ command, args }); return { stdout: "", stderr: "" }; } },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].args.slice(0, 3)).toEqual([
      "extract", "https://build.protomaps.com/20260715.pmtiles", "/tmp/almaty.pmtiles.partial",
    ]);
    expect(calls[0].args).toContain("--download-threads=1");
    expect(calls[0].args).toContain("--bbox=76.55,42.95,77.35,43.55");
  });

  it("retries only a bounded number of transient CLI failures", async () => {
    const runProcessImpl = vi.fn(async () => {
      const error = new Error("network connection reset");
      error.stderr = "connection reset";
      throw error;
    });
    await expect(extractRegion({ url: "https://example.test/map.pmtiles" }, region, "/tmp/fail.partial", {
      runProcessImpl, maxAttempts: 3, sleepImpl: async () => undefined,
    })).rejects.toThrow(/network/);
    expect(runProcessImpl).toHaveBeenCalledTimes(3);
  });
});

describe("PMTiles validation and atomic files", () => {
  it("validates PMTiles v3 magic and non-empty root directory", () => {
    const header = Buffer.alloc(127);
    header.write("PMTiles", 0, "ascii");
    header[7] = 3;
    header.writeBigUInt64LE(127n, 8);
    header.writeBigUInt64LE(24n, 16);
    expect(parsePmtilesHeaderBytes(header)).toEqual({ specVersion: 3, rootOffset: 127, rootLength: 24 });
    header[7] = 2;
    expect(() => parsePmtilesHeaderBytes(header)).toThrow(/v3/);
  });

  it("validates bounds and zoom returned by PMTiles CLI", () => {
    expect(validateHeaderJson({ bounds: [76.54, 42.94, 77.36, 43.56], minzoom: 0, maxzoom: 15 }, region)).toBeTruthy();
    expect(() => validateHeaderJson({ bounds: [77, 43, 77.1, 43.1], minzoom: 0, maxzoom: 15 }, region)).toThrow(/bounds/);
  });

  it("calculates checksum as a stream", async () => {
    const directory = await temporaryDirectory();
    const path = join(directory, "file.pmtiles");
    await writeFile(path, "routecraft");
    expect(await sha256File(path)).toBe("721d9ef0938c4c3ea3b834ab22f6a864c8a2455131d5b9b3a827c97e6e55c826");
  });

  it("writes a validated manifest atomically", async () => {
    const directory = await temporaryDirectory();
    const manifestPath = join(directory, "manifest.json");
    const manifest = { version: 1, regions: [] };
    await atomicWriteManifest(manifestPath, manifest);
    expect(JSON.parse(await readFile(manifestPath, "utf8"))).toEqual(manifest);
    await expect(stat(`${manifestPath}.partial`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(() => validateManifest({ version: 1, regions: [{ id: "x", available: true }] })).toThrow();
  });

  it("removes stale partials but keeps fresh work", async () => {
    const directory = await temporaryDirectory();
    const oldPath = join(directory, "old.partial");
    const freshPath = join(directory, "fresh.partial");
    await writeFile(oldPath, "old");
    await writeFile(freshPath, "fresh");
    await utimes(oldPath, new Date(0), new Date(0));
    expect(await cleanupStalePartials(directory, 1000, Date.now())).toBe(1);
    await expect(stat(oldPath)).rejects.toMatchObject({ code: "ENOENT" });
    expect((await stat(freshPath)).isFile()).toBe(true);
  });
});

describe("rollback, retention and resource guards", () => {
  it("keeps the previous manifest when publication verification fails", async () => {
    const mapsPath = await temporaryDirectory();
    const countryDirectory = join(mapsPath, "kz");
    await mkdir(countryDirectory);
    const oldFile = "kz-almaty-2026.07.01.pmtiles";
    await writeFile(join(countryDirectory, oldFile), "old map");
    const previous = {
      version: 1,
      regions: [{
        id: region.id, country: region.country, name: region.name, version: "2026.07.01",
        url: `/maps/kz/${oldFile}`, fileName: oldFile, sizeBytes: 7, sha256: "a".repeat(64),
        bounds: region.bounds, minZoom: 0, maxZoom: 15, available: true,
      }],
    };
    const manifestPath = join(mapsPath, "manifest.json");
    await writeFile(manifestPath, JSON.stringify(previous));
    const context = {
      mapsPath, manifestPath, config: { regions: [region] }, baseUrl: "http://routecraft.test",
      retentionCount: 2, diskSafetyBytes: 0, minMemoryBytes: 1,
      getFreeDiskBytes: async () => 1_000_000,
      getAvailableMemoryBytes: async () => 1_000_000,
      extractRegion: async (_source, _region, partialPath) => writeFile(partialPath, "new map"),
      validatePmtilesFile: async () => ({ sizeBytes: 7 }),
      sha256File: async () => "b".repeat(64),
      atomicWriteManifest,
      verifyPublishedMap: async () => { throw new Error("HTTP verification failed"); },
      applyRetention,
    };
    await expect(updateOneRegion(context, region, { url: "https://example.test/20260716.pmtiles", version: "2026.07.16" }))
      .rejects.toThrow(/verification/);
    expect(JSON.parse(await readFile(manifestPath, "utf8"))).toEqual(previous);
    expect(await readFile(join(countryDirectory, oldFile), "utf8")).toBe("old map");
  });

  it("keeps active plus one rollback map and removes older orphans", async () => {
    const directory = await temporaryDirectory();
    for (let index = 1; index <= 3; index += 1) {
      const path = join(directory, `kz-almaty-2026.07.0${index}.pmtiles`);
      await writeFile(path, String(index));
      await utimes(path, new Date(index * 1000), new Date(index * 1000));
    }
    const removed = await applyRetention(directory, "kz-almaty", "kz-almaty-2026.07.03.pmtiles", 2);
    expect(removed.sort()).toEqual(["kz-almaty-2026.07.01.pmtiles"]);
  });

  it("prevents a second updater with an atomic lock", async () => {
    const directory = await temporaryDirectory();
    const release = await acquireUpdaterLock(directory);
    await expect(acquireUpdaterLock(directory)).rejects.toThrow(/уже запущен/);
    await release();
    const releaseAgain = await acquireUpdaterLock(directory);
    await releaseAgain();
  });

  it("fails before extraction when disk or memory is insufficient", () => {
    expect(requiredDiskBytes(100, 50, 25)).toBe(275);
    expect(() => assertSufficientDisk(274, 275)).toThrow(/места/);
    expect(() => assertSufficientMemory(99, 100)).toThrow(/памяти/);
  });
});
