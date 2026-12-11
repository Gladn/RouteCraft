import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const originalMapsPath = process.env.ROUTECRAFT_MAPS_PATH;

afterEach(async () => {
  if (originalMapsPath === undefined) delete process.env.ROUTECRAFT_MAPS_PATH;
  else process.env.ROUTECRAFT_MAPS_PATH = originalMapsPath;
  vi.restoreAllMocks();
});

describe("global PMTiles route", () => {
  it("falls back to the remote Range proxy when the local global archive is absent", async () => {
    const mapsPath = await mkdtemp(join(tmpdir(), "routecraft-maps-"));
    process.env.ROUTECRAFT_MAPS_PATH = mapsPath;
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), {
      status: 206,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": "bytes 0-2/3",
        "Content-Length": "3",
      },
    }));

    try {
      const response = await GET(
        new Request("http://routecraft.test/maps/global/v4.pmtiles", { headers: { Range: "bytes=0-2" } }),
        { params: Promise.resolve({ path: ["global", "v4.pmtiles"] }) },
      );

      expect(response.status).toBe(206);
      expect(response.headers.get("x-routecraft-map-proxy")).toBe("stream");
      expect(upstream).toHaveBeenCalledOnce();
      expect(await response.arrayBuffer()).toEqual(new Uint8Array([1, 2, 3]).buffer);
    } finally {
      await rm(mapsPath, { recursive: true, force: true });
    }
  });
});
