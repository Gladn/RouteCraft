import { expect, test } from "@playwright/test";

test("deletes a saved route with an in-app confirmation when browser dialogs are blocked", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(async () => (await indexedDB.databases()).some((database) => database.name === "routecraft"));
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("routeHistory", "readwrite");
    transaction.objectStore("routeHistory").put({
      id: "delete-me",
      name: "Удаляемый маршрут",
      createdAt: "2026-07-16T09:00:00.000Z",
      updatedAt: "2026-07-16T09:00:00.000Z",
      routeMode: "free-finish",
      optimizationMode: "fast",
      objective: "fastest",
      start: {
        id: "start",
        inputValue: "Старт",
        displayName: "Старт",
        coordinates: { lat: 43.2, lon: 76.9 },
      },
      points: [{
        id: "stop",
        inputValue: "Остановка",
        displayName: "Остановка",
        coordinates: { lat: 43.21, lon: 76.91 },
      }],
      precedence: [],
    });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
    window.confirm = () => false;
    window.dispatchEvent(new Event("routecraft:history-changed"));
  });

  await expect(page.getByText("Удаляемый маршрут")).toBeVisible();
  await page.getByRole("button", { name: "Удалить маршрут «Удаляемый маршрут»" }).click();
  const dialog = page.getByRole("dialog", { name: "Удалить маршрут?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/будет удалён только с этого устройства/)).toBeVisible();
  await dialog.getByRole("button", { name: "Удалить маршрут" }).click();

  await expect(page.getByText("Удаляемый маршрут")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("routeHistory", "readonly");
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = transaction.objectStore("routeHistory").get("delete-me");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return value === undefined;
  })).toBe(true);
});
