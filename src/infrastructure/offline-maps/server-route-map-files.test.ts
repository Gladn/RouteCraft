import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import type { OfflineMapPackageJob } from "@/domain/offline-map/route-package";
import { deleteServerRouteMapFiles } from "./server-route-map-files";

describe("server route map deletion", () => {
  it("removes final and partial artifacts for every segment", async () => {
    const directory = await mkdtemp(join(tmpdir(), "routecraft-server-delete-"));
    await mkdir(join(directory, "segment.pmtiles.partial.work"));
    await writeFile(join(directory, "segment.pmtiles"), "final");
    await writeFile(join(directory, "segment.pmtiles.partial"), "partial");
    const job = {
      packages: [{ fileName: "segment.pmtiles" }],
    } as OfflineMapPackageJob;

    await expect(deleteServerRouteMapFiles(job, directory)).resolves.toBe(1);
    await expect(readFile(join(directory, "segment.pmtiles"))).rejects.toThrow();
    await expect(readFile(join(directory, "segment.pmtiles.partial"))).rejects.toThrow();
    await expect(readFile(join(directory, "segment.pmtiles.partial.work"))).rejects.toThrow();
    await rm(directory, { recursive: true, force: true });
  });
});
