export type StorageCapacity = {
  quotaBytes: number | null;
  usageBytes: number;
  freeBytes: number | null;
  enough: boolean;
  persistent: boolean;
};

const DOWNLOAD_HEADROOM = 1.12;

export function requiredInstallationCapacityBytes(packageSizeBytes: number): number {
  return Math.max(0, packageSizeBytes) * 2;
}

export async function checkStorageCapacity(
  requiredBytes: number,
  storage: Pick<StorageManager, "estimate" | "persist"> = navigator.storage,
): Promise<StorageCapacity> {
  const estimate = await storage.estimate();
  const quotaBytes = estimate.quota ?? null;
  const usageBytes = estimate.usage ?? 0;
  const freeBytes = quotaBytes === null ? null : Math.max(0, quotaBytes - usageBytes);
  const persistent = typeof storage.persist === "function" ? await storage.persist() : false;
  return {
    quotaBytes,
    usageBytes,
    freeBytes,
    enough: freeBytes === null || freeBytes >= requiredBytes * DOWNLOAD_HEADROOM,
    persistent,
  };
}
