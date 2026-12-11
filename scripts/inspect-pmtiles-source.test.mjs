import { describe, expect, it } from "vitest";
import { inspectMapSource } from "./inspect-pmtiles-source.mjs";

describe("PMTiles source inspector", () => {
  it("inspects a local archive through byte ranges", async () => {
    const report = await inspectMapSource("e2e/fixtures/test-routecraft.pmtiles");
    expect(report).toMatchObject({
      sourceKind: "local",
      pmtiles: { specificationVersion: 3, tileType: "MVT", minZoom: 0, maxZoom: 0 },
      vectorLayers: [{ id: "test_fixture_1pmtiles" }],
    });
  });
});
