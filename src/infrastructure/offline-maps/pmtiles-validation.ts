import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { PMTiles } from "pmtiles";
import type { OfflineMapRegion } from "@/domain/offline-map/types";
import { OpfsPmTilesSource } from "./pmtiles-archive-source";

type FileStorage = {
  getFile(fileName: string): Promise<File>;
};

export class OfflineMapCorruptedError extends Error {
  constructor(public readonly reason: string) {
    super("Файл офлайн-карты повреждён или не соответствует manifest.");
    this.name = "OfflineMapCorruptedError";
  }
}

export async function calculateFileSha256(file: File): Promise<string> {
  const hash = sha256.create();
  const reader = file.stream().getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      hash.update(value);
      await Promise.resolve();
    }
    return bytesToHex(hash.digest());
  } finally {
    reader.releaseLock();
  }
}

function boundsCoverExpected(
  actual: [number, number, number, number],
  expected: OfflineMapRegion["bounds"],
  tolerance = 0.000_01,
): boolean {
  return actual[0] <= expected[0] + tolerance
    && actual[1] <= expected[1] + tolerance
    && actual[2] >= expected[2] - tolerance
    && actual[3] >= expected[3] - tolerance;
}

export async function validatePmTilesArchive(options: {
  storage: FileStorage;
  fileName: string;
  region: OfflineMapRegion;
  verifyChecksum?: boolean;
}): Promise<void> {
  const file = await options.storage.getFile(options.fileName);
  if (file.size !== options.region.sizeBytes) {
    throw new OfflineMapCorruptedError("size_mismatch");
  }
  const source = new OpfsPmTilesSource(
    options.storage as never,
    options.fileName,
    `validation://${options.fileName}:${file.lastModified}:${file.size}`,
  );
  try {
    const archive = new PMTiles(source);
    const header = await archive.getHeader();
    if (header.specVersion !== 3) throw new OfflineMapCorruptedError("unsupported_spec_version");
    if (header.minZoom !== options.region.minZoom || header.maxZoom !== options.region.maxZoom) {
      throw new OfflineMapCorruptedError("zoom_mismatch");
    }
    if (!boundsCoverExpected(
      [header.minLon, header.minLat, header.maxLon, header.maxLat],
      options.region.bounds,
    )) {
      throw new OfflineMapCorruptedError("bounds_mismatch");
    }
    await archive.getMetadata();
  } catch (error) {
    if (error instanceof OfflineMapCorruptedError) throw error;
    throw new OfflineMapCorruptedError("invalid_header_or_directory");
  }
  if (options.verifyChecksum !== false && options.region.sha256) {
    const actual = await calculateFileSha256(file);
    if (actual.toLowerCase() !== options.region.sha256.toLowerCase()) {
      throw new OfflineMapCorruptedError("checksum_mismatch");
    }
  }
}
