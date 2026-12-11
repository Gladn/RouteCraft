export const CACHE_PREFIX = "routecraft:";
export const CHUNK_MANIFEST = "/pwa-chunks.json";
export const NAVIGATION_NETWORK_TIMEOUT_MS = 1_500;
export const NAVIGATION_NETWORK_DEADLINE_MS = 10_000;

export const CRITICAL_SHELL_PAGES = ["/", "/trip", "/offline"] as const;
export const CRITICAL_STATIC_ASSETS = [
  "/fonts/InterVariable.woff2",
  "/map-assets/sprites/v4/light.json",
  "/map-assets/sprites/v4/light.png",
  "/map-assets/sprites/v4/light@2x.json",
  "/map-assets/sprites/v4/light@2x.png",
  "/map-assets/sprites/v4/dark.json",
  "/map-assets/sprites/v4/dark.png",
  "/map-assets/sprites/v4/dark@2x.json",
  "/map-assets/sprites/v4/dark@2x.png",
  ...["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"].flatMap((font) =>
    ["0-255", "1024-1279", "8192-8447"].map((range) =>
      `/map-assets/fonts/${font}/${range}.pbf`,
    ),
  ),
] as const;
export const OPTIONAL_STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/icons/routecraft-icon.svg",
  "/icons/routecraft-maskable.svg",
] as const;

export type ServiceWorkerCacheNames = {
  version: string;
  shell: string;
  assets: string;
};

export type CacheLike = {
  match(input: RequestInfo | URL): Promise<Response | undefined>;
  put(input: RequestInfo | URL, response: Response): Promise<void>;
};

export type CacheStorageLike = {
  open(name: string): Promise<CacheLike>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
};

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

type ChunkManifest = { version: number; assets: string[] };

export function cacheNamesForBuild(buildId: string): ServiceWorkerCacheNames {
  const version = `${CACHE_PREFIX}${buildId}`;
  return { version, shell: `${version}:shell`, assets: `${version}:assets` };
}

async function fetchRequired(fetcher: FetchLike, url: string): Promise<Response> {
  const response = await fetcher(url, { cache: "reload" });
  if (!response.ok) throw new Error(`Critical resource ${url} returned ${response.status}`);
  return response;
}

async function readChunkManifest(fetcher: FetchLike): Promise<{
  response: Response;
  manifest: ChunkManifest;
}> {
  const response = await fetchRequired(fetcher, CHUNK_MANIFEST);
  const manifest = await response.clone().json() as ChunkManifest;
  if (!Array.isArray(manifest.assets) || !manifest.assets.length) {
    throw new Error("Critical chunk manifest is empty or invalid");
  }
  if (manifest.assets.some((asset) => !asset.startsWith("/_next/static/"))) {
    throw new Error("Critical chunk manifest contains an unsafe URL");
  }
  return { response, manifest };
}

async function cacheResource(
  cache: CacheLike,
  fetcher: FetchLike,
  url: string,
): Promise<void> {
  const response = await fetchRequired(fetcher, url);
  await cache.put(url, response);
}

export async function validateCriticalCaches(
  cacheStorage: CacheStorageLike,
  names: ServiceWorkerCacheNames,
): Promise<boolean> {
  const shell = await cacheStorage.open(names.shell);
  const assets = await cacheStorage.open(names.assets);
  const manifestResponse = await assets.match(CHUNK_MANIFEST);
  if (!manifestResponse) return false;
  let manifest: ChunkManifest;
  try {
    manifest = await manifestResponse.json() as ChunkManifest;
  } catch {
    return false;
  }
  if (!Array.isArray(manifest.assets) || !manifest.assets.length) return false;
  const requiredShell = await Promise.all(CRITICAL_SHELL_PAGES.map((url) => shell.match(url)));
  const requiredAssets = await Promise.all(
    [...CRITICAL_STATIC_ASSETS, ...manifest.assets].map((url) => assets.match(url)),
  );
  return requiredShell.every(Boolean) && requiredAssets.every(Boolean);
}

export async function installCriticalShell(options: {
  cacheStorage: CacheStorageLike;
  fetcher: FetchLike;
  names: ServiceWorkerCacheNames;
  cleanupIncompleteCaches?: boolean;
}): Promise<void> {
  const { cacheStorage, fetcher, names } = options;
  try {
    const shell = await cacheStorage.open(names.shell);
    const assets = await cacheStorage.open(names.assets);
    const { response, manifest } = await readChunkManifest(fetcher);
    await assets.put(CHUNK_MANIFEST, response);
    await Promise.all([
      ...CRITICAL_SHELL_PAGES.map((url) => cacheResource(shell, fetcher, url)),
      ...CRITICAL_STATIC_ASSETS.map((url) => cacheResource(assets, fetcher, url)),
      ...manifest.assets.map((url) => cacheResource(assets, fetcher, url)),
    ]);
    if (!await validateCriticalCaches(cacheStorage, names)) {
      throw new Error("Critical application shell validation failed");
    }
  } catch (error) {
    if (options.cleanupIncompleteCaches ?? true) {
      await Promise.allSettled([
        cacheStorage.delete(names.shell),
        cacheStorage.delete(names.assets),
      ]);
    }
    throw error;
  }
}

export async function cacheOptionalResources(options: {
  cacheStorage: CacheStorageLike;
  fetcher: FetchLike;
  names: ServiceWorkerCacheNames;
}): Promise<void> {
  const cache = await options.cacheStorage.open(options.names.assets);
  await Promise.allSettled(
    OPTIONAL_STATIC_ASSETS.map((url) => cacheResource(cache, options.fetcher, url)),
  );
}

export async function activateValidatedCaches(options: {
  cacheStorage: CacheStorageLike;
  names: ServiceWorkerCacheNames;
}): Promise<void> {
  if (!await validateCriticalCaches(options.cacheStorage, options.names)) {
    throw new Error("Refusing to activate an incomplete offline shell");
  }
  const names = await options.cacheStorage.keys();
  await Promise.all(names
    .filter((name) => name.startsWith(CACHE_PREFIX) && !name.startsWith(`${options.names.version}:`))
    .map((name) => options.cacheStorage.delete(name)));
}

async function storeShellResponse(
  pathname: string,
  response: Response,
  cacheStorage: CacheStorageLike,
  names: ServiceWorkerCacheNames,
): Promise<void> {
  if (!CRITICAL_SHELL_PAGES.includes(pathname as typeof CRITICAL_SHELL_PAGES[number])) return;
  const cache = await cacheStorage.open(names.shell);
  await cache.put(pathname, response.clone());
}

async function cachedNavigationFallback(
  request: Request,
  cacheStorage: CacheStorageLike,
  names: ServiceWorkerCacheNames,
): Promise<Response | undefined> {
  const cache = await cacheStorage.open(names.shell);
  const pathname = new URL(request.url).pathname;
  return await cache.match(request)
    ?? await cache.match(pathname)
    ?? await cache.match("/offline");
}

function deadline<T>(milliseconds: number, value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), milliseconds));
}

export async function navigationResponse(options: {
  request: Request;
  fetcher: FetchLike;
  cacheStorage: CacheStorageLike;
  names: ServiceWorkerCacheNames;
  timeoutMs?: number;
  deadlineMs?: number;
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<Response> {
  const controller = new AbortController();
  const pathname = new URL(options.request.url).pathname;
  const criticalNavigation = CRITICAL_SHELL_PAGES.includes(
    pathname as typeof CRITICAL_SHELL_PAGES[number],
  );
  const network = options.fetcher(options.request, { signal: controller.signal })
    .then(async (response) => {
      if (!response.ok && criticalNavigation) return null;
      if (response.ok) await storeShellResponse(pathname, response, options.cacheStorage, options.names);
      return response;
    })
    .catch(() => null);
  const deadlineTimer = setTimeout(
    () => controller.abort(),
    options.deadlineMs ?? NAVIGATION_NETWORK_DEADLINE_MS,
  );
  const quick = await Promise.race([
    network,
    deadline(options.timeoutMs ?? NAVIGATION_NETWORK_TIMEOUT_MS, null),
  ]);
  if (quick) {
    clearTimeout(deadlineTimer);
    return quick;
  }
  const cached = await cachedNavigationFallback(options.request, options.cacheStorage, options.names);
  if (cached) {
    options.waitUntil?.(network.finally(() => clearTimeout(deadlineTimer)));
    return cached;
  }
  const eventual = await Promise.race([
    network,
    deadline(options.deadlineMs ?? NAVIGATION_NETWORK_DEADLINE_MS, null),
  ]);
  clearTimeout(deadlineTimer);
  return eventual ?? new Response(
    "RouteCraft недоступен офлайн. Подготовьте приложение при стабильном соединении.",
    { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
}

async function staticAssetResponse(options: {
  request: Request;
  fetcher: FetchLike;
  cacheStorage: CacheStorageLike;
  names: ServiceWorkerCacheNames;
}): Promise<Response> {
  const cache = await options.cacheStorage.open(options.names.assets);
  const cached = await cache.match(options.request);
  if (cached) return cached;
  const response = await options.fetcher(options.request);
  if (response.ok) await cache.put(options.request, response.clone());
  return response;
}

type WorkerEvent = { waitUntil(promise: Promise<unknown>): void };
type WorkerMessageEvent = WorkerEvent & {
  data?: { type?: string };
  ports: Array<{ postMessage(value: unknown): void }>;
};
type WorkerFetchEvent = WorkerEvent & {
  request: Request;
  respondWith(response: Promise<Response>): void;
};
type WorkerScope = {
  location: { href: string; origin: string };
  caches: CacheStorageLike;
  fetch: FetchLike;
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: string, listener: (event: never) => void): void;
};

export function bootstrapServiceWorker(scope: WorkerScope): void {
  const buildId = new URL(scope.location.href).searchParams.get("v") || "development";
  const names = cacheNamesForBuild(buildId);
  const fetcher: FetchLike = (input, init) => scope.fetch(input, init);

  scope.addEventListener("install", ((event: WorkerEvent) => {
    event.waitUntil((async () => {
      await installCriticalShell({ cacheStorage: scope.caches, fetcher, names });
      await cacheOptionalResources({ cacheStorage: scope.caches, fetcher, names }).catch(() => undefined);
    })());
  }) as never);

  scope.addEventListener("activate", ((event: WorkerEvent) => {
    event.waitUntil((async () => {
      await activateValidatedCaches({ cacheStorage: scope.caches, names });
      await scope.clients.claim();
    })());
  }) as never);

  scope.addEventListener("message", ((event: WorkerMessageEvent) => {
    if (event.data?.type === "SKIP_WAITING") {
      event.waitUntil(scope.skipWaiting());
      return;
    }
    if (event.data?.type === "CHECK_TRIP_READY") {
      event.waitUntil(validateCriticalCaches(scope.caches, names).then((ready) => {
        event.ports[0]?.postMessage({ ok: ready, buildId, chunksReady: ready, assetsReady: ready });
      }));
      return;
    }
    if (event.data?.type === "PRECACHE_TRIP") {
      event.waitUntil((async () => {
        try {
          const alreadyReady = await validateCriticalCaches(scope.caches, names);
          if (!alreadyReady) {
            await installCriticalShell({
              cacheStorage: scope.caches,
              fetcher,
              names,
              cleanupIncompleteCaches: false,
            });
          }
          event.ports[0]?.postMessage({ ok: true, buildId, chunksReady: true, assetsReady: true });
        } catch {
          event.ports[0]?.postMessage({ ok: false, buildId, chunksReady: false, assetsReady: false });
        }
      })());
    }
  }) as never);

  scope.addEventListener("fetch", ((event: WorkerFetchEvent) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== scope.location.origin || url.pathname.startsWith("/api/")) return;
    if (request.mode === "navigate") {
      event.respondWith(navigationResponse({
        request,
        fetcher,
        cacheStorage: scope.caches,
        names,
        waitUntil: (promise) => event.waitUntil(promise),
      }));
      return;
    }
    if (
      url.pathname.startsWith("/_next/static/")
      || url.pathname.startsWith("/map-assets/")
      || ["script", "style", "font", "image", "worker"].includes(request.destination)
    ) {
      event.respondWith(staticAssetResponse({ request, fetcher, cacheStorage: scope.caches, names }));
    }
  }) as never);
}

const possibleWorkerScope = globalThis as unknown as Partial<WorkerScope>;
if (possibleWorkerScope.clients && possibleWorkerScope.caches && possibleWorkerScope.skipWaiting) {
  bootstrapServiceWorker(possibleWorkerScope as WorkerScope);
}
