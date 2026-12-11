import { describe, expect, it } from "vitest";
import type { OfflineMapMetadata, OfflineMapRegion } from "@/domain/offline-map/types";
import { getOfflineMapInstallationState } from "./offline-map-installation-state";

const region: OfflineMapRegion = {
  id: "kz-almaty", country: "KZ", name: "Алматы", version: "2026.08",
  url: "/almaty.pmtiles", fileName: "almaty-08.pmtiles", sizeBytes: 10,
  bounds: [76, 43, 77, 44], minZoom: 0, maxZoom: 15, available: true,
};
const installed: OfflineMapMetadata = {
  regionId: region.id, version: "2026.07", fileName: "almaty-07.pmtiles",
  sizeBytes: 9, status: "installed", bounds: region.bounds, updatedAt: "2026-07-01T00:00:00.000Z",
};

describe("offline map installation state", () => {
  it("keeps an older working map while offering an update", () => {
    expect(getOfflineMapInstallationState(region, installed, false)).toBe("installed-update-available");
  });

  it("distinguishes current, downloading, failed and corrupted states", () => {
    expect(getOfflineMapInstallationState(region, { ...installed, version: region.version, fileName: region.fileName }, false)).toBe("installed-current");
    expect(getOfflineMapInstallationState(region, installed, true)).toBe("downloading");
    expect(getOfflineMapInstallationState(region, { ...installed, status: "failed" }, false)).toBe("failed");
    expect(getOfflineMapInstallationState(region, { ...installed, status: "corrupted" }, false)).toBe("corrupted");
  });
});
