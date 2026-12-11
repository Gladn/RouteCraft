import { expect, test } from "@playwright/test";

test("clears the planner through RouteCraft confirmation when native dialogs are blocked", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.confirm = () => false; });

  const start = page.getByRole("combobox", { name: "Стартовая точка" });
  await start.fill("Текущий адрес");
  await page.getByRole("button", { name: "Новый маршрут" }).click();

  const firstDialog = page.getByRole("dialog", { name: "Создать новый маршрут?" });
  await expect(firstDialog).toBeVisible();
  await firstDialog.getByRole("button", { name: "Оставить текущий маршрут" }).click();
  await expect(start).toHaveValue("Текущий адрес");

  await page.getByRole("button", { name: "Новый маршрут" }).click();
  const secondDialog = page.getByRole("dialog", { name: "Создать новый маршрут?" });
  await secondDialog.getByRole("button", { name: "Очистить и начать заново" }).click();

  await expect(start).toHaveValue("");
  await expect(secondDialog).toHaveCount(0);
});
