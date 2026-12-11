import type { OfflineMapDownloadProgress, OfflineMapRegion } from "@/domain/offline-map/types";
import { checkStorageCapacity } from "./storage-capacity";

type StorageManagerWithDirectory = StorageManager & {
  getDirectory?: () => Promise<FileSystemDirectoryHandle>;
};

export class OpfsMapArchiveStorage {
  isSupported(): boolean {
    return typeof navigator !== "undefined" && typeof (navigator.storage as StorageManagerWithDirectory).getDirectory === "function";
  }

  private async mapsDirectory(): Promise<FileSystemDirectoryHandle> {
    const storage = navigator.storage as StorageManagerWithDirectory;
    if (!storage.getDirectory) throw new Error("Офлайн-карты не поддерживаются этим браузером.");
    const root = await storage.getDirectory();
    const routeCraft = await root.getDirectoryHandle("routecraft", { create: true });
    return routeCraft.getDirectoryHandle("maps", { create: true });
  }

  async getFile(fileName: string): Promise<File> {
    const directory = await this.mapsDirectory();
    return (await directory.getFileHandle(fileName)).getFile();
  }

  async hasFile(fileName: string, expectedSize?: number): Promise<boolean> {
    try {
      const file = await this.getFile(fileName);
      return file.size > 0 && (!expectedSize || file.size === expectedSize);
    } catch { return false; }
  }

  async getFileInfo(fileName: string): Promise<{ name: string; size: number; lastModified: number } | null> {
    try {
      const file = await this.getFile(fileName);
      return { name: fileName, size: file.size, lastModified: file.lastModified };
    } catch {
      return null;
    }
  }

  async listFiles(): Promise<Array<{ name: string; size: number; lastModified: number }>> {
    const directory = await this.mapsDirectory();
    const iterable = directory as unknown as {
      values(): AsyncIterableIterator<FileSystemHandle>;
    };
    const result: Array<{ name: string; size: number; lastModified: number }> = [];
    for await (const handle of iterable.values()) {
      if (handle.kind !== "file") continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      result.push({ name: handle.name, size: file.size, lastModified: file.lastModified });
    }
    return result;
  }

  async remove(fileName: string): Promise<void> {
    const directory = await this.mapsDirectory();
    try { await directory.removeEntry(fileName); } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
    }
  }

  async ensureCapacity(additionalBytes: number): Promise<void> {
    const capacity = await checkStorageCapacity(additionalBytes);
    if (!capacity.enough) {
      throw new Error("На устройстве недостаточно свободного места для завершения установки карты.");
    }
  }

  async download(
    region: OfflineMapRegion,
    signal: AbortSignal,
    onProgress: (progress: OfflineMapDownloadProgress) => void,
    targetFileName = region.fileName,
  ): Promise<{ downloadedBytes: number; expiresAt?: string }> {
    const directory = await this.mapsDirectory();
    await this.remove(targetFileName);
    const handle = await directory.getFileHandle(targetFileName, { create: true });
    const writable = await handle.createWritable();
    let downloadedBytes = 0;
    try {
      const response = await fetch(region.url, { signal, cache: "no-store" });
      if (!response.ok || !response.body) throw new Error("Файл офлайн-карты недоступен на сервере.");
      const declaredSize = Number(response.headers.get("Content-Length")) || region.sizeBytes;
      const reader = response.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        signal.throwIfAborted();
        await writable.write(value);
        downloadedBytes += value.byteLength;
        onProgress({ regionId: region.id, downloadedBytes, totalBytes: declaredSize, percent: declaredSize ? Math.min(100, downloadedBytes / declaredSize * 100) : 0 });
      }
      await writable.close();
      if (region.sizeBytes && downloadedBytes !== region.sizeBytes) throw new Error("Размер загруженной карты не совпадает с manifest.");
      return {
        downloadedBytes,
        expiresAt: response.headers.get("X-RouteCraft-Package-Expires-At") ?? undefined,
      };
    } catch (error) {
      try { await writable.abort(error); } catch { /* The partial file is removed below. */ }
      await this.remove(targetFileName);
      throw error;
    }
  }

  async copyFile(sourceFileName: string, targetFileName: string, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const source = await this.getFile(sourceFileName);
    signal.throwIfAborted();
    const directory = await this.mapsDirectory();
    const target = await directory.getFileHandle(targetFileName, { create: true });
    const writable = await target.createWritable();
    const reader = source.stream().getReader();
    try {
      while (true) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        signal.throwIfAborted();
        await writable.write(value);
      }
      signal.throwIfAborted();
      await writable.close();
    } catch (error) {
      await reader.cancel(error).catch(() => undefined);
      try { await writable.abort(error); } catch { /* The incomplete target is removed below. */ }
      await this.remove(targetFileName);
      throw error;
    } finally {
      reader.releaseLock();
    }
  }
}

export const opfsMapArchiveStorage = new OpfsMapArchiveStorage();
