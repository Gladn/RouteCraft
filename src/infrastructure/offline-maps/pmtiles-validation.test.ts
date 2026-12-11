import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OfflineMapRegion } from "@/domain/offline-map/types";
import { calculateFileSha256, OfflineMapCorruptedError, validatePmTilesArchive } from "./pmtiles-validation";

const bytes = readFileSync(join(process.cwd(), "e2e", "fixtures", "test-routecraft.pmtiles"));
const region: OfflineMapRegion = {
  id: "test", country: "KZ", name: "Тестовая карта", version: "1",
  url: "/maps/test.pmtiles", fileName: "test.pmtiles", sizeBytes: 468,
  sha256: "f3f65093582c81625cdfab11b3d1a27c2fb6aadcf8bd9802b2ad694d4d7cdca5",
  bounds: [0, 0, 0.9999999, 1], minZoom: 0, maxZoom: 0, available: true,
};

describe("PMTiles integrity validation", () => {
  it("validates size, v3 header, root directory, metadata, bounds, zoom and SHA-256", async () => {
    const file = new File([bytes], region.fileName, { lastModified: 1 });
    await expect(validatePmTilesArchive({ storage: { getFile: async () => file }, fileName: file.name, region }))
      .resolves.toBeUndefined();
    expect(await calculateFileSha256(file)).toBe(region.sha256);
  });

  it("rejects a same-sized file with an invalid PMTiles signature", async () => {
    const corrupted = new Uint8Array(bytes);
    corrupted[0] = 0;
    const file = new File([corrupted], region.fileName, { lastModified: 1 });
    await expect(validatePmTilesArchive({
      storage: { getFile: async () => file },
      fileName: file.name,
      region: { ...region, sha256: undefined },
    })).rejects.toBeInstanceOf(OfflineMapCorruptedError);
  });
});
