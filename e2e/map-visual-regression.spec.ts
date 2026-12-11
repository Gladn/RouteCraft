import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test, type BrowserContext } from "@playwright/test";
import { fulfillPmTilesRange } from "./helpers/pmtiles";
import { seedVisualPlannerRoute } from "./helpers/planner-snapshot";

const fixture = readFileSync(join(process.cwd(), "e2e", "fixtures", "routecraft-map-v4.pmtiles"));
const detailFixture = readFileSync(join(process.cwd(), "e2e", "fixtures", "routecraft-detail-map-v4.pmtiles"));
const detailFixtureSha256 = createHash("sha256").update(detailFixture).digest("hex");

async function mockMapAssets(context: BrowserContext, regions: unknown[] = []) {
  await context.route("**/maps/manifest.json", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ version: 1, regions }),
  }));
  await context.route("**/maps/global/v4.pmtiles", (route) => fulfillPmTilesRange(route, fixture));
  await context.route("https://protomaps.github.io/basemaps-assets/fonts/**", (route) => {
    const url = new URL(route.request().url());
    const range = basename(url.pathname);
    const font = decodeURIComponent(url.pathname.split("/").at(-2) ?? "Noto Sans Regular");
    const allowedFont = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"].includes(font) ? font : "Noto Sans Regular";
    const allowedRange = ["0-255.pbf", "1024-1279.pbf", "8192-8447.pbf"].includes(range) ? range : "0-255.pbf";
    return route.fulfill({ status: 200, contentType: "application/x-protobuf", body: readFileSync(join(process.cwd(), "public", "map-assets", "fonts", allowedFont, allowedRange)) });
  });
}

async function preparePlanner(page: import("@playwright/test").Page) {
  await page.goto("/offline");
  await seedVisualPlannerRoute(page);
  await page.goto("/?visual-test=1");
  const map = page.locator("[data-map-rendering-status='remote-ready']");
  await expect(map).toHaveAttribute("data-road-layer-ready", "true");
  await expect(map).toHaveAttribute("data-rendered-road-features", /[1-9]\d*/);
  await expect(map).toHaveAttribute("data-rendered-route-features", /[1-9]\d*/);
  await expect(map).toHaveAttribute("data-label-layer-ready", "true");
  await expect(map).toHaveAttribute("data-route-layer-ready", "true");
  await expect(map).toHaveAttribute("data-map-style-applied", "dark:default");
  await expect(page.locator(".route-marker")).toHaveCount(5);
  return { map, canvas: page.locator(".map-canvas") };
}

async function waitForMapPaint(page: import("@playwright/test").Page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".maplibregl-canvas");
    const context = canvas?.getContext("webgl2");
    if (!canvas || !context || canvas.width === 0 || canvas.height === 0) return false;
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    context.readPixels(0, 0, canvas.width, canvas.height, context.RGBA, context.UNSIGNED_BYTE, pixels);
    let routeBluePixels = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (pixels[offset] >= 30 && pixels[offset] <= 100 && pixels[offset + 1] >= 90 && pixels[offset + 1] <= 170 && pixels[offset + 2] >= 205) {
        routeBluePixels += 1;
        if (routeBluePixels >= 20) return true;
      }
    }
    return false;
  });
}

test("visual basemap themes, route, markers and driver mode stay readable", async ({ context, page }) => {
  await context.addInitScript(() => { document.documentElement.dataset.theme = "dark"; localStorage.removeItem("routecraft:map-mode"); });
  await mockMapAssets(context);
  const { map, canvas } = await preparePlanner(page);
  await expect(map).toHaveAttribute("data-camera-mode", "overview");
  await page.getByRole("button", { name: "Следующая точка" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "next-leg");
  await expect(page.locator(".route-marker")).toHaveCount(2);
  await page.locator(".order-point-button", { hasText: "Центральный парк" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "stop-detail");
  await expect(map).toHaveAttribute("data-selected-point-index", "2");
  await expect.poll(async () => Number(await map.getAttribute("data-map-zoom"))).toBeGreaterThanOrEqual(18);
  await expect(map).toHaveAttribute("data-rendered-address-features", /[1-9]\d*/);
  await expect(page.getByRole("region", { name: "Подробности точки маршрута" })).toContainText("Центральный парк");
  await expect(page.getByText("Предпросмотр будущей точки")).toBeVisible();
  const detailCameraRevision = Number(await map.getAttribute("data-camera-revision"));
  await page.getByRole("button", { name: "На весь маршрут" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "overview");
  await expect.poll(async () => Number(await map.getAttribute("data-camera-revision"))).toBeGreaterThan(detailCameraRevision);
  await expect.poll(async () => Number(await map.getAttribute("data-map-zoom"))).toBeLessThan(10);
  await expect(page.locator(".route-marker")).toHaveCount(5);
  const mapCanvas = page.locator(".maplibregl-canvas").first();
  const box = await mapCanvas.boundingBox();
  if (!box) throw new Error("Map canvas is not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2 + 10, { steps: 3 });
  await page.mouse.up();
  await expect(map).toHaveAttribute("data-camera-mode", "manual");
  const manualCameraRevision = Number(await map.getAttribute("data-camera-revision"));
  await page.getByRole("button", { name: "На весь маршрут" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "overview");
  await expect.poll(async () => Number(await map.getAttribute("data-camera-revision"))).toBeGreaterThan(manualCameraRevision);
  await expect.poll(async () => Number(await map.getAttribute("data-map-zoom"))).toBeLessThan(10);
  await waitForMapPaint(page);

  await expect(canvas).toHaveScreenshot("almaty-dark-remote-route-5-markers-desktop.png", { animations: "disabled", maxDiffPixelRatio: .04 });

  const darkCameraRevision = Number(await map.getAttribute("data-camera-revision"));
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await expect(map).toHaveAttribute("data-map-style-applied", "light:default");
  await expect.poll(async () => Number(await map.getAttribute("data-camera-revision"))).toBeGreaterThan(darkCameraRevision);
  await expect(map).toHaveAttribute("data-rendered-road-features", /[1-9]\d*/);
  await expect(map).toHaveAttribute("data-rendered-route-features", /[1-9]\d*/);
  await waitForMapPaint(page);
  await expect(canvas).toHaveScreenshot("almaty-light-desktop.png", { animations: "disabled", maxDiffPixelRatio: .04 });

  const driverButton = page.getByRole("button", { name: "Для водителя", exact: true });
  await expect(driverButton).toHaveCount(1);
  const lightCameraRevision = Number(await map.getAttribute("data-camera-revision"));
  await driverButton.click();
  await expect(map).toHaveAttribute("data-map-style-applied", "light:driver");
  await expect.poll(async () => Number(await map.getAttribute("data-map-pitch"))).toBeGreaterThanOrEqual(40);
  await expect.poll(async () => Number(await map.getAttribute("data-camera-revision"))).toBeGreaterThan(lightCameraRevision);
  await expect(map).toHaveAttribute("data-rendered-road-features", /[1-9]\d*/);
  await expect(map).toHaveAttribute("data-rendered-route-features", /[1-9]\d*/);
  await waitForMapPaint(page);
  await expect(canvas).toHaveScreenshot("driver-mode-desktop.png", { animations: "disabled", maxDiffPixelRatio: .04 });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(canvas).toHaveScreenshot("ufa-driver-mobile.png", { animations: "disabled", maxDiffPixelRatio: .05 });
});

test("installed local PMTiles renders the complete offline style", async ({ context, page }) => {
  let packageRequests = 0;
  await context.addInitScript(() => { document.documentElement.dataset.theme = "dark"; });
  await mockMapAssets(context);
  await context.route("**/api/offline-map-packages", async (route) => {
    packageRequests += 1;
    const input = route.request().postDataJSON() as { routeId: string; routeRevision: string; stops: Array<{ id: string }> };
    const packageId = "map-bbbbbbbbbbbbbbbbbbbbbbbb-s001";
    const now = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        packageId: "map-bbbbbbbbbbbbbbbbbbbbbbbb",
        routeId: input.routeId,
        routeRevision: input.routeRevision,
        status: "ready",
        stage: "ready",
        createdAt: now,
        updatedAt: now,
        expiresAt: now,
        packages: [{
          packageId,
          routeId: input.routeId,
          routeRevision: input.routeRevision,
          segmentIndex: 0,
          legId: `leg:1:route-start:${input.stops[0].id}`,
          fromStopId: "route-start",
          toStopId: input.stops[0].id,
          fileName: `${packageId}.pmtiles`,
          url: `/maps/routes/${packageId}.pmtiles`,
          sizeBytes: detailFixture.byteLength,
          checksum: detailFixtureSha256,
          bounds: [0, 0, .9999999, 1],
          minZoom: 0,
          maxZoom: 18,
          coverage: {
            overview: { bounds: [0, 0, .9999999, 1], minZoom: 5, maxZoom: 9 },
            corridor: { bounds: [0, 0, .9999999, 1], minZoom: 10, maxZoom: 13 },
            stops: { bounds: [0, 0, .9999999, 1], minZoom: 14, maxZoom: 16 },
            stopDetail: { bounds: [0, 0, .9999999, 1], minZoom: 17, maxZoom: 18 },
          },
          status: "ready",
          createdAt: now,
        }],
      }),
    });
  });
  await context.route("**/maps/routes/map-bbbbbbbbbbbbbbbbbbbbbbbb-s001.pmtiles", (route) => route.fulfill({ status: 200, contentType: "application/vnd.pmtiles", headers: { "Content-Length": String(detailFixture.byteLength) }, body: detailFixture }));
  await page.goto("/offline");
  await seedVisualPlannerRoute(page);
  await page.goto("/?visual-test=1");
  expect(packageRequests).toBe(0);
  const download = page.getByRole("button", { name: "Скачать карту маршрута" });
  await expect(download).toBeVisible();
  await download.click();
  await expect.poll(() => packageRequests).toBe(1);
  const map = page.locator("[data-map-mode='local']");
  await expect(map).toHaveAttribute("data-road-layer-ready", "true");
  await expect(map).toHaveAttribute("data-rendered-road-features", /[1-9]\d*/);
  await expect(map).toHaveAttribute("data-label-layer-ready", "true");
  await expect(map).toHaveAttribute("data-rendered-route-features", /[1-9]\d*/);
  await waitForMapPaint(page);
  await expect(page.locator(".map-canvas")).toHaveScreenshot("local-pmtiles-offline-style.png", { animations: "disabled", maxDiffPixelRatio: .04 });
  await page.locator(".order-point-button", { hasText: "Улица Абая" }).click();
  await expect(map).toHaveAttribute("data-camera-mode", "stop-detail");
  await expect(map).toHaveAttribute("data-preferred-archive-id", "map-bbbbbbbbbbbbbbbbbbbbbbbb-s001");
});

test("offline route without local coverage is explicit instead of silently gray", async ({ context, page }) => {
  await context.addInitScript(() => { document.documentElement.dataset.theme = "dark"; });
  await mockMapAssets(context);
  await preparePlanner(page);
  await page.waitForFunction(async () => Boolean(await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  const map = page.locator("[data-map-rendering-status='no-offline-coverage']");
  await expect(map).toHaveAttribute("data-map-mode", "none");
  await expect(page.getByText("Нет загруженной карты этой области")).toBeVisible();
  await expect(page.locator(".map-canvas")).toHaveScreenshot("no-offline-coverage-route-only.png", { animations: "disabled", maxDiffPixelRatio: .04 });
});
