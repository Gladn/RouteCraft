import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const fixturePath = join(process.cwd(), "e2e", "fixtures", "routecraft-detail-map-v4.pmtiles");
const fixture = readFileSync(fixturePath);
const checksum = createHash("sha256").update(fixture).digest("hex");
const jobId = "map-aaaaaaaaaaaaaaaaaaaaaaaa";
const stopCoordinates = [[0.52, 0.52], [0.55, 0.54], [0.58, 0.56]] as const;
const segment = (index: number, fromStopId: string, toStopId: string) => {
  const [lon, lat] = stopCoordinates[index];
  const detailBounds: [number, number, number, number] = [lon - .01, lat - .01, lon + .01, lat + .01];
  return ({
  packageId: `${jobId}-s00${index + 1}`,
  routeId: "offline-pmtiles-trip",
  routeRevision: "route-0",
  segmentIndex: index,
  legId: `leg:${index + 1}:${fromStopId}:${toStopId}`,
  fromStopId,
  toStopId,
  fileName: `${jobId}-s00${index + 1}.pmtiles`,
  url: `/maps/routes/${jobId}-s00${index + 1}.pmtiles`,
  sizeBytes: fixture.byteLength,
  checksum,
  bounds: [0, 0, 0.9999999, 1],
  minZoom: 0,
  maxZoom: 18,
  coverage: {
    overview: { bounds: [0, 0, 0.9999999, 1], minZoom: 5, maxZoom: 9 },
    corridor: { bounds: [0.45, 0.45, 0.65, 0.65], minZoom: 10, maxZoom: 13 },
    stops: { bounds: detailBounds, minZoom: 14, maxZoom: 16 },
    stopDetail: { bounds: detailBounds, minZoom: 17, maxZoom: 18 },
  },
  status: "ready",
  createdAt: "2026-07-16T09:00:00.000Z",
  });
};
const routeJob = {
  packageId: jobId,
  routeId: "offline-pmtiles-trip",
  routeRevision: "route-0",
  status: "ready",
  stage: "ready",
  packages: [
    segment(0, "route-start", "stop-1"),
    segment(1, "stop-1", "stop-2"),
    segment(2, "stop-2", "stop-3"),
  ],
  createdAt: "2026-07-16T09:00:00.000Z",
  updatedAt: "2026-07-16T09:00:00.000Z",
  expiresAt: "2026-07-30T09:00:00.000Z",
};

test("installs PMTiles and restores the complete trip offline from OPFS", async ({ context, page }) => {
  test.setTimeout(90_000);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 0.51, longitude: 0.51 });
  await context.route("**/maps/manifest.json", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ version: 1, regions: [] }),
  }));
  await context.route("**/api/offline-map-packages", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(routeJob),
  }));
  await context.route(`**/api/offline-map-packages/${jobId}`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(routeJob),
  }));
  await context.route("**/maps/routes/*.pmtiles", (route) => route.fulfill({
    status: 200,
    contentType: "application/vnd.pmtiles",
    headers: { "Content-Length": String(fixture.byteLength) },
    body: fixture,
  }));
  await context.route("https://**", (route) => route.abort());

  await page.goto("/");
  await page.waitForFunction(
    async () => (await indexedDB.databases()).some((database) => database.name === "routecraft"),
    undefined,
    { timeout: 20_000 },
  );
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const now = "2026-07-16T09:00:00.000Z";
    const trip = {
      id: "offline-pmtiles-trip",
      revision: 1,
      status: "in-progress",
      routeMode: "free-finish",
      optimizationMode: "balanced",
      objective: "balanced",
      precedence: [],
      source: {
        routePointId: "start",
        displayName: "Тестовая база",
        originalAddress: "Стартовый адрес",
        coordinates: { lat: 0.5, lon: 0.5 },
      },
      startedAt: now,
      completedAt: null,
      cancelledAt: null,
      updatedAt: now,
      currentStopId: "stop-1",
      stops: [
        {
          id: "stop-1",
          routePointId: "warehouse",
          originalSequence: 1,
          currentSequence: 1,
          displayName: "Тестовый склад",
          originalAddress: "Адрес склада, 25",
          coordinates: { lat: 0.52, lon: 0.52 },
          status: "current",
          kind: "destination",
          lockedAsFinal: false,
          completedAt: null,
          skippedAt: null,
          priority: "normal",
          orderConstraint: "none",
        },
        {
          id: "stop-2",
          routePointId: "client",
          originalSequence: 2,
          currentSequence: 2,
          displayName: "Клиент Бета",
          originalAddress: "Адрес клиента, 48",
          coordinates: { lat: 0.54, lon: 0.55 },
          status: "pending",
          kind: "destination",
          lockedAsFinal: false,
          completedAt: null,
          skippedAt: null,
          priority: "normal",
          orderConstraint: "none",
        },
        {
          id: "stop-3",
          routePointId: "finish",
          originalSequence: 3,
          currentSequence: 3,
          displayName: "Финальный пункт",
          originalAddress: "Финальная улица, 77",
          coordinates: { lat: 0.56, lon: 0.58 },
          status: "pending",
          kind: "destination",
          lockedAsFinal: false,
          completedAt: null,
          skippedAt: null,
          priority: "normal",
          orderConstraint: "none",
        },
      ],
      originalRouteDurationSeconds: 900,
      originalRouteDistanceMeters: 8_000,
      remainingRouteDurationSeconds: 900,
      remainingRouteDistanceMeters: 8_000,
      remainingGeometry: [[0.5, 0.5], [0.52, 0.52], [0.55, 0.54], [0.58, 0.56]],
      remainingNavigationSteps: [{
        distanceMeters: 8_000,
        durationSeconds: 900,
        name: "Тестовая дорога",
        maneuver: { type: "depart", location: [0.5, 0.5] },
      }],
      rebuildCount: 0,
    };
    const transaction = database.transaction("activeTrip", "readwrite");
    transaction.objectStore("activeTrip").put({ key: "active", version: 3, trip });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });

  await page.reload();
  await page.getByRole("button", { name: "Продолжить поездку" }).click();
  await expect(page).toHaveURL(/\/trip$/);
  await expect(page.getByText("Тестовый склад").first()).toBeVisible();
  await expect(page.getByText("Адрес склада, 25").first()).toBeVisible();
  const map = page.locator("[data-map-mode]").first();
  await page.getByRole("button", { name: "Следующая точка" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "next-leg");
  await expect(map).toHaveAttribute("data-visible-stop-count", "1");
  await page.getByRole("button", { name: "Подробнее о точке", exact: true }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "stop-detail");
  await expect(page.getByRole("region", { name: "Подробности точки" })).toBeVisible();
  await page.getByRole("button", { name: "Показать дорогу до точки" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "next-leg");
  await page.getByRole("button", { name: "Открыть панель управления поездкой" }).click();
  const download = page.getByRole("button", { name: "Скачать карту маршрута" });
  await expect(download).toBeVisible();
  await download.click();
  await expect(page.getByText("Офлайн-карта установлена")).toBeVisible();

  const persistedMap = await page.evaluate(async ({ fileName, regionId }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("offlineMaps", "readonly");
    const metadata = await new Promise<unknown>((resolve, reject) => {
      const request = transaction.objectStore("offlineMaps").get(regionId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    const storage = navigator.storage as StorageManager & {
      getDirectory(): Promise<FileSystemDirectoryHandle>;
    };
    const root = await storage.getDirectory();
    const routeCraft = await root.getDirectoryHandle("routecraft");
    const maps = await routeCraft.getDirectoryHandle("maps");
    const file = await (await maps.getFileHandle(fileName)).getFile();
    return { metadata, size: file.size };
  }, { fileName: `${jobId}-s001.pmtiles`, regionId: `${jobId}-s001` });
  expect(persistedMap).toMatchObject({
    metadata: {
      regionId: `${jobId}-s001`,
      routeId: "offline-pmtiles-trip",
      routeRevision: "route-0",
      legId: "leg:1:route-start:stop-1",
      status: "installed",
      coverage: { stopDetail: { bounds: [.51, .51, .53, .53], minZoom: 17, maxZoom: 18 } },
    },
    size: fixture.byteLength,
  });

  await expect(map).toHaveAttribute("data-map-mode", "local");
  await expect(map).toHaveAttribute("data-map-loaded", "true");
  await expect(map).toHaveAttribute("data-basemap-source-ready", "true");
  await expect(map).toHaveAttribute("data-road-layer-ready", "true");
  await expect(map).toHaveAttribute("data-label-layer-ready", "true");
  await expect(map).toHaveAttribute("data-route-layer-ready", "true");
  await expect(map).toHaveAttribute("data-map-source-key", /opfs:/);

  const mapCanvas = page.locator(".trip-map canvas.maplibregl-canvas");
  await mapCanvas.evaluate((canvas) => { canvas.dataset.gpsLifecycle = "original"; });
  await context.setGeolocation({ latitude: 0.515, longitude: 0.515 });
  await page.waitForTimeout(1_100);
  await context.setGeolocation({ latitude: 0.518, longitude: 0.518 });
  await page.waitForTimeout(1_100);
  await expect(mapCanvas).toHaveAttribute("data-gps-lifecycle", "original");
  await expect(map).toHaveAttribute("data-map-loaded", "true");

  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const worker = navigator.serviceWorker.controller ?? registration?.active;
    if (!worker) return false;
    return await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timeout = window.setTimeout(() => resolve(false), 3_000);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timeout);
        resolve(event.data?.ok === true && event.data?.chunksReady === true);
      };
      worker.postMessage({ type: "CHECK_TRIP_READY" }, [channel.port2]);
    });
  }, undefined, { timeout: 30_000 });

  await page.close();
  await context.setOffline(true);
  const offlinePage = await context.newPage();
  await offlinePage.goto("/trip", { waitUntil: "domcontentloaded" });
  await expect(offlinePage.getByText("Тестовый склад").first()).toBeVisible();
  await expect(offlinePage.getByText("Адрес склада, 25").first()).toBeVisible();
  const offlineMap = offlinePage.locator("[data-map-mode]").first();
  await expect(offlineMap).toHaveAttribute("data-map-mode", "local");
  await expect(offlineMap).toHaveAttribute("data-map-loaded", "true");
  await expect(offlineMap).toHaveAttribute("data-basemap-source-ready", "true");
  await expect(offlineMap).toHaveAttribute("data-route-layer-ready", "true");

  await offlinePage.getByRole("button", { name: /Посещено вручную/ }).click();
  await expect(offlinePage.getByText("Клиент Бета").first()).toBeVisible();
  await expect(offlinePage.locator("[data-map-source-key]").first()).toHaveAttribute("data-map-source-key", /s002/);
  await expect(offlinePage.locator("[data-preferred-archive-id]").first()).toHaveAttribute("data-preferred-archive-id", `${jobId}-s002`);
  await offlinePage.getByRole("button", { name: "На весь маршрут" }).click();
  await expect(offlinePage.locator("[data-camera-mode]").first()).toHaveAttribute("data-camera-mode", "overview");
  await expect(offlinePage.locator("[data-visible-stop-count]").first()).toHaveAttribute("data-visible-stop-count", "3");
  await offlinePage.reload({ waitUntil: "domcontentloaded" });
  await expect(offlinePage.getByText("Клиент Бета").first()).toBeVisible();
  await expect(offlinePage.locator("[data-map-mode]").first()).toHaveAttribute("data-map-mode", "local");
});
