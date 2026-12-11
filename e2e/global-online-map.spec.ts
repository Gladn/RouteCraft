import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { fulfillPmTilesRange } from "./helpers/pmtiles";

const fixture = readFileSync(join(process.cwd(), "e2e", "fixtures", "routecraft-map-v4.pmtiles"));

test("loads the global online basemap when no configured offline region covers the route", async ({ context, page }) => {
  let releaseRemote!: () => void;
  const remoteGate = new Promise<void>((resolve) => { releaseRemote = resolve; });

  await context.route("**/maps/manifest.json", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ version: 1, regions: [] }),
  }));
  await context.route("**/maps/global/v4.pmtiles", async (route) => {
    await remoteGate;
    await fulfillPmTilesRange(route, fixture);
  });

  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "Карта загружается" })).toBeVisible();

  releaseRemote();

  const map = page.locator("[data-map-mode]").first();
  await expect(map).toHaveAttribute("data-map-mode", "remote");
  await expect(map).toHaveAttribute("data-map-source-key", /\/maps\/global\/v4\.pmtiles/);
  await expect(map).toHaveAttribute("data-basemap-source-ready", "true");
  await expect(map).toHaveAttribute("data-road-layer-ready", "true");
  await expect(map).toHaveAttribute("data-label-layer-ready", "true");
  await expect(map).toHaveAttribute("data-map-rendering-status", "remote-ready");
  await expect(page.getByText("Карта не загрузилась")).toHaveCount(0);
});
