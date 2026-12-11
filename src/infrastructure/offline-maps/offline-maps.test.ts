import { describe, expect, it } from "vitest";
import { parseOfflineMapManifest } from "./map-manifest";
import { geometryIsCovered, RegionMapProvider } from "./region-map.provider";
import { OfflineFirstMapArchiveSource, OpfsPmTilesSource, RemotePmTilesSource } from "./pmtiles-archive-source";
import type { OfflineMapRegion } from "@/domain/offline-map/types";

const region: OfflineMapRegion = { id: "kz-almaty", country: "KZ", name: "Алматы", version: "1", url: "/almaty.pmtiles", fileName: "almaty.pmtiles", sizeBytes: 100, bounds: [76.7, 43.1, 77.2, 43.4], minZoom: 0, maxZoom: 15, available: true };

describe("offline map architecture", () => {
  it("parses the manifest", () => {
    expect(parseOfflineMapManifest({ version: 1, regions: [region] }).regions[0].id).toBe("kz-almaty");
  });

  it("selects a region only when the complete geometry with margin is covered", async () => {
    const provider = new RegionMapProvider([region]);
    const inside: [number, number][] = [[76.9, 43.2], [77.0, 43.3]];
    const partial: [number, number][] = [[76.9, 43.2], [77.3, 43.3]];
    expect(geometryIsCovered(inside, region)).toBe(true);
    expect(await provider.findCoveringRegion(inside)).toMatchObject({ id: "kz-almaty" });
    expect(await provider.findCoveringRegion(partial)).toBeNull();
  });

  it("uses local first, then remote, then a true offline fallback", async () => {
    const resolver = new OfflineFirstMapArchiveSource("https://example.test/world.pmtiles");
    expect((await resolver.resolve({ localFileName: "almaty.pmtiles", regionId: "kz-almaty", online: true }))?.getKey()).toContain("opfs://");
    expect(await resolver.resolve({ online: true })).toBeInstanceOf(RemotePmTilesSource);
    expect(await resolver.resolve({ online: false })).toBeNull();
  });

  it("reads only the requested byte range from an OPFS file adapter", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const source = new OpfsPmTilesSource({ getFile: async () => new File([bytes], "map.pmtiles", { lastModified: 1 }) } as never, "map.pmtiles", "opfs://map");
    const result = await source.getBytes(1, 3);
    expect(Array.from(new Uint8Array(result.data))).toEqual([2, 3, 4]);
  });
});
