import type { OfflineMapMetadataRepository } from "@/application/ports/offline-map.port";
import type { OfflineMapMetadata } from "@/domain/offline-map/types";

export const INTERRUPTED_DOWNLOAD_TTL_MS = 6 * 60 * 60 * 1_000;

type StorageFile = { name: string; size: number; lastModified: number };
type ReconcileStorage = {
  listFiles(): Promise<StorageFile[]>;
  remove(fileName: string): Promise<void>;
};

export async function reconcileOfflineMapStorage(options: {
  metadataRepository: OfflineMapMetadataRepository;
  storage: ReconcileStorage;
  now?: number;
  interruptedDownloadTtlMs?: number;
}): Promise<OfflineMapMetadata[]> {
  const now = options.now ?? Date.now();
  const ttl = options.interruptedDownloadTtlMs ?? INTERRUPTED_DOWNLOAD_TTL_MS;
  const files = await options.storage.listFiles();
  const filesByName = new Map(files.map((file) => [file.name, file]));
  let metadata = await options.metadataRepository.getAll();
  const retainedFiles = new Set<string>();

  metadata = await Promise.all(metadata.map(async (entry) => {
    let next = entry;
    const pending = entry.pendingInstallation;
    if (pending) {
      const interrupted = now - Date.parse(pending.startedAt) > ttl;
      if (interrupted) {
        await options.storage.remove(pending.partialFileName).catch(() => undefined);
        next = entry.status === "installed"
          ? { ...entry, pendingInstallation: undefined, updatedAt: new Date(now).toISOString() }
          : { ...entry, status: "failed", pendingInstallation: undefined, updatedAt: new Date(now).toISOString() };
        await options.metadataRepository.save(next);
      } else {
        retainedFiles.add(pending.partialFileName);
        retainedFiles.add(pending.fileName);
      }
    } else if (entry.status === "downloading" && now - Date.parse(entry.updatedAt) > ttl) {
      next = { ...entry, status: "failed", updatedAt: new Date(now).toISOString() };
      await options.metadataRepository.save(next);
    }

    if (next.status === "installed" || next.status === "corrupted") {
      const file = filesByName.get(next.fileName);
      if (!file) {
        next = { ...next, status: "failed", updatedAt: new Date(now).toISOString() };
        await options.metadataRepository.save(next);
      } else if (file.size !== next.sizeBytes) {
        next = { ...next, status: "corrupted", updatedAt: new Date(now).toISOString() };
        await options.metadataRepository.save(next);
        retainedFiles.add(next.fileName);
      } else {
        retainedFiles.add(next.fileName);
      }
    }
    return next;
  }));

  await Promise.all(files
    .filter((file) => !retainedFiles.has(file.name))
    .map((file) => options.storage.remove(file.name).catch(() => undefined)));
  return metadata;
}
