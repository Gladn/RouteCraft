import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { fulfillPmTilesRange } from "./helpers/pmtiles";
import { seedVisualPlannerRoute } from "./helpers/planner-snapshot";

const fixture = readFileSync(join(process.cwd(), "e2e", "fixtures", "routecraft-map-v4.pmtiles"));
const packageId = "map-cccccccccccccccccccccccc";

test("cancel stops server-side offline map preparation", async ({ context, page }) => {
  let deleteRequests = 0;
  let releaseCreate!: () => void;
  const createGate = new Promise<void>((resolve) => { releaseCreate = resolve; });
  const job = (status: "queued" | "preparing" | "cancelled") => ({
    packageId,
    routeId: "cancel-test-route",
    routeRevision: "route-test",
    status,
    stage: status === "cancelled" ? "cancelled" : status === "queued" ? "queued" : "preparing-route",
    packages: [],
    createdAt: "2026-07-16T09:00:00.000Z",
    updatedAt: "2026-07-16T09:00:01.000Z",
    expiresAt: "2026-07-30T09:00:00.000Z",
  });

  await context.route("**/maps/manifest.json", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ version: 1, regions: [] }),
  }));
  await context.route("**/maps/global/v4.pmtiles", (route) => fulfillPmTilesRange(route, fixture));
  await context.route("**/api/offline-map-packages", async (route) => {
    await createGate;
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify(job("queued")),
    });
  });
  await context.route(`**/api/offline-map-packages/${packageId}`, (route) => {
    if (route.request().method() === "DELETE") {
      deleteRequests += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(job("cancelled")) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(job("preparing")) });
  });

  await page.goto("/");
  await seedVisualPlannerRoute(page);
  await page.reload();
  await page.getByRole("button", { name: "Скачать карту маршрута" }).click();
  await expect(page.getByText("Подготавливаем офлайн-карту")).toBeVisible();
  await page.getByRole("button", { name: "Отменить" }).click();
  releaseCreate();

  await expect.poll(() => deleteRequests).toBe(1);
  await expect(page.getByText("Подготовка карты отменена")).toBeVisible();
});
