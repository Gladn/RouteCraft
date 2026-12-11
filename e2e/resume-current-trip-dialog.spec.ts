import { expect, test } from "@playwright/test";
import { seedActiveTrip } from "./helpers/active-trip";
import { seedVisualPlannerRoute } from "./helpers/planner-snapshot";

test("continues the current trip from the replace-trip dialog in driver mode", async ({ page }) => {
  await page.goto("/offline");
  await seedVisualPlannerRoute(page);
  await seedActiveTrip(page);
  await page.goto("/");

  await expect(page.getByText("У вас есть незавершенная поездка")).toBeVisible();
  await page.getByRole("button", { name: "Начать поездку", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Начать новую поездку?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Закрыть подтверждение" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("button", { name: "Начать поездку", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Начать новую поездку?" });
  await dialog.getByRole("button", { name: "Продолжить текущую" }).click();

  await expect(page).toHaveURL(/\/trip$/);
  await expect(page.locator("main.trip-page.driver-view")).toBeVisible();
  await expect(page.getByText("Текущая доставка").first()).toBeVisible();
  await expect(page.locator("[data-map-style-mode='driver']").first()).toBeVisible();
  const mapMode = page.getByRole("group", { name: "Вид карты" });
  await expect(mapMode.getByRole("button", { name: "Для водителя" })).toHaveAttribute("aria-pressed", "true");
  await mapMode.getByRole("button", { name: "Обычный" }).click();
  await mapMode.getByRole("button", { name: "Для водителя" }).click();
  await mapMode.getByRole("button", { name: "Обычный" }).click();
  const map = page.locator("[data-map-style-mode]").first();
  await expect(map).toHaveAttribute("data-map-style-applied", "dark:default");
  await expect.poll(async () => Number(await map.getAttribute("data-map-pitch"))).toBeLessThan(1);
  await mapMode.getByRole("button", { name: "Для водителя" }).click();
  await expect(map).toHaveAttribute("data-map-style-applied", "dark:driver");
  await expect.poll(async () => Number(await map.getAttribute("data-map-pitch"))).toBeGreaterThan(40);
  await page.getByRole("button", { name: "На весь маршрут", exact: true }).click();
  await expect(map).toHaveAttribute("data-active-route-coordinates", "2");
  await expect(map).toHaveAttribute("data-future-route-coordinates", "2");
});

test("finishes the current trip and clears the planner without entering trip mode", async ({ page }) => {
  await page.goto("/offline");
  await seedVisualPlannerRoute(page);
  await seedActiveTrip(page);
  await page.goto("/");

  await page.getByRole("button", { name: "Начать поездку", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Начать новую поездку?" });
  await dialog.getByRole("button", { name: "Завершить поездку и очистить" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("main.trip-page")).toHaveCount(0);
  await expect(page.getByText("У вас есть незавершенная поездка")).toHaveCount(0);
  await expect(page.getByText("Маршрут готов")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Найти лучший маршрут" })).toBeDisabled();
  await expect.poll(() => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("activeTrip", "readonly");
    const result = await new Promise((resolve, reject) => {
      const request = transaction.objectStore("activeTrip").get("active");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return result;
  })).toBeUndefined();
});
