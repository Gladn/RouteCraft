import { describe, expect, it, vi } from "vitest";
import {
  activateValidatedCaches,
  cacheNamesForBuild,
  type CacheLike,
  type CacheStorageLike,
  CHUNK_MANIFEST,
  CRITICAL_SHELL_PAGES,
  CRITICAL_STATIC_ASSETS,
  installCriticalShell,
  navigationResponse,
  validateCriticalCaches,
} from "./service-worker";

function cacheKey(input: RequestInfo | URL): string {
  if (typeof input === "string") return new URL(input, "https://routecraft.test").pathname;
  if (input instanceof URL) return input.pathname;
  return new URL(input.url).pathname;
}

class MemoryCache implements CacheLike {
  readonly values = new Map<string, Response>();
  async match(input: RequestInfo | URL) {
    return this.values.get(cacheKey(input))?.clone();
  }
  async put(input: RequestInfo | URL, response: Response) {
    this.values.set(cacheKey(input), response.clone());
  }
}

class MemoryCacheStorage implements CacheStorageLike {
  readonly values = new Map<string, MemoryCache>();
  async open(name: string) {
    let cache = this.values.get(name);
    if (!cache) {
      cache = new MemoryCache();
      this.values.set(name, cache);
    }
    return cache;
  }
  async keys() { return [...this.values.keys()]; }
  async delete(name: string) { return this.values.delete(name); }
}

function successfulFetcher(failedUrl?: string) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const path = cacheKey(input);
    if (path === failedUrl) return new Response("failed", { status: 503 });
    if (path === CHUNK_MANIFEST) {
      return Response.json({ version: 1, assets: ["/_next/static/trip.js", "/_next/static/app.css"] });
    }
    return new Response(path, { status: 200, headers: { "Content-Type": path === "/trip" ? "text/html" : "application/octet-stream" } });
  });
}

describe("atomic service worker cache lifecycle", () => {
  it("installs and validates every critical shell resource atomically", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const names = cacheNamesForBuild("new");
    await installCriticalShell({ cacheStorage, names, fetcher: successfulFetcher() });
    expect(await validateCriticalCaches(cacheStorage, names)).toBe(true);
    const shell = await cacheStorage.open(names.shell) as MemoryCache;
    const assets = await cacheStorage.open(names.assets) as MemoryCache;
    expect(shell.values.size).toBe(CRITICAL_SHELL_PAGES.length);
    expect(assets.values.size).toBe(CRITICAL_STATIC_ASSETS.length + 3);
  });

  it("rejects installation and removes only the incomplete new caches", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const oldNames = cacheNamesForBuild("old");
    const newNames = cacheNamesForBuild("new");
    (await cacheStorage.open(oldNames.shell) as MemoryCache).values.set("/trip", new Response("working old trip"));
    await expect(installCriticalShell({
      cacheStorage,
      names: newNames,
      fetcher: successfulFetcher("/_next/static/trip.js"),
    })).rejects.toThrow("Critical resource");
    expect(cacheStorage.values.has(oldNames.shell)).toBe(true);
    expect(cacheStorage.values.has(newNames.shell)).toBe(false);
    expect(cacheStorage.values.has(newNames.assets)).toBe(false);
  });

  it("does not destroy an active cache when an explicit repair attempt fails", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const names = cacheNamesForBuild("active");
    const shell = await cacheStorage.open(names.shell) as MemoryCache;
    shell.values.set("/trip", new Response("working active trip"));

    await expect(installCriticalShell({
      cacheStorage,
      names,
      fetcher: successfulFetcher("/_next/static/trip.js"),
      cleanupIncompleteCaches: false,
    })).rejects.toThrow("Critical resource");

    expect(await (await cacheStorage.open(names.shell)).match("/trip")).toBeTruthy();
  });

  it("deletes old caches only after the new critical cache passes validation", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const oldNames = cacheNamesForBuild("old");
    const newNames = cacheNamesForBuild("new");
    await cacheStorage.open(oldNames.shell);
    await cacheStorage.open(oldNames.assets);
    await installCriticalShell({ cacheStorage, names: newNames, fetcher: successfulFetcher() });
    await activateValidatedCaches({ cacheStorage, names: newNames });
    expect(await cacheStorage.keys()).toEqual([newNames.shell, newNames.assets]);
  });

  it("returns cached trip quickly when a navigation request stalls", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const names = cacheNamesForBuild("ready");
    (await cacheStorage.open(names.shell) as MemoryCache).values.set("/trip", new Response("cached trip"));
    const response = await navigationResponse({
      request: new Request("https://routecraft.test/trip"),
      fetcher: () => new Promise(() => undefined),
      cacheStorage,
      names,
      timeoutMs: 1,
      deadlineMs: 10,
    });
    expect(await response.text()).toBe("cached trip");
  });

  it("uses the cached trip when the network returns an unsuccessful response", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const names = cacheNamesForBuild("ready");
    (await cacheStorage.open(names.shell) as MemoryCache).values.set("/trip", new Response("cached trip"));
    const response = await navigationResponse({
      request: new Request("https://routecraft.test/trip"),
      fetcher: async () => new Response("upstream failure", { status: 503 }),
      cacheStorage,
      names,
    });
    expect(await response.text()).toBe("cached trip");
  });
});
