import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMapFileResponse } from "./map-file-response";

let mapsPath: string;

beforeEach(async () => {
  mapsPath = await mkdtemp(join(tmpdir(), "routecraft-map-endpoint-"));
  await mkdir(join(mapsPath, "kz"));
  await writeFile(join(mapsPath, "kz", "almaty.pmtiles"), Buffer.from("0123456789abcdef"));
  await writeFile(join(mapsPath, "manifest.json"), JSON.stringify({ version: 1, regions: [] }));
});

afterEach(async () => {
  await rm(mapsPath, { recursive: true, force: true });
});

function request(path: string[], init?: RequestInit) {
  return createMapFileResponse(new Request("http://routecraft.test/maps/file", init), path, { mapsPath });
}

describe("PMTiles Route Handler", () => {
  it("streams GET and provides immutable byte-serving headers", async () => {
    const response = await request(["kz", "almaty.pmtiles"]);
    expect(response.status).toBe(200);
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-length")).toBe("16");
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect(await response.text()).toBe("0123456789abcdef");
  });

  it("supports HEAD without a response body", async () => {
    const response = await request(["kz", "almaty.pmtiles"], { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers.get("content-length")).toBe("16");
  });

  it.each([
    ["bounded", "bytes=2-5", "2345", "bytes 2-5/16"],
    ["suffix", "bytes=-4", "cdef", "bytes 12-15/16"],
    ["open ended", "bytes=12-", "cdef", "bytes 12-15/16"],
  ])("supports %s range", async (_name, range, expected, contentRange) => {
    const response = await request(["kz", "almaty.pmtiles"], { headers: { Range: range } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(contentRange);
    expect(response.headers.get("content-length")).toBe("4");
    expect(await response.text()).toBe(expected);
  });

  it("returns 416 for an unsatisfiable or multi-range request", async () => {
    for (const range of ["bytes=99-100", "bytes=0-1,4-5", "items=0-1"]) {
      const response = await request(["kz", "almaty.pmtiles"], { headers: { Range: range } });
      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */16");
    }
  });

  it("uses validators and returns 304", async () => {
    const initial = await request(["kz", "almaty.pmtiles"]);
    const etag = initial.headers.get("etag") as string;
    await initial.body?.cancel();
    const cached = await request(["kz", "almaty.pmtiles"], { headers: { "If-None-Match": etag } });
    expect(cached.status).toBe(304);
    expect(cached.body).toBeNull();
  });

  it("serves manifest with no-cache and falls back when it is absent", async () => {
    const response = await request(["manifest.json"]);
    expect(response.headers.get("cache-control")).toBe("no-cache, must-revalidate");
    expect(response.headers.get("content-type")).toContain("application/json");
    await rm(join(mapsPath, "manifest.json"));
    const fallback = await request(["manifest.json"]);
    const manifest = await fallback.json() as { regions: { available: boolean }[] };
    expect(manifest.regions.every((region) => !region.available)).toBe(true);
  });

  it("returns 404 and never exposes arbitrary files", async () => {
    await writeFile(join(mapsPath, "secret.env"), "secret");
    expect((await request(["kz", "missing.pmtiles"])).status).toBe(404);
    expect((await request(["secret.env"])).status).toBe(400);
  });

  it.each([
    ["..", "secret.pmtiles"],
    ["%2e%2e", "secret.pmtiles"],
    ["%252e%252e", "secret.pmtiles"],
    ["kz", "%252e%252e%252fsecret.pmtiles"],
    ["kz\\..\\secret.pmtiles"],
  ])("blocks traversal %#", async (...parts) => {
    expect((await request(parts)).status).toBe(400);
  });

  it("reads only a requested range from a large file", async () => {
    const large = Buffer.alloc(4 * 1024 * 1024, 7);
    await writeFile(join(mapsPath, "kz", "large.pmtiles"), large);
    const response = await request(["kz", "large.pmtiles"], { headers: { Range: "bytes=1048576-1048591" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-length")).toBe("16");
    expect((await response.arrayBuffer()).byteLength).toBe(16);
  });
});
