import { expect, test } from "@playwright/test";

test("starts a prepared trip even when preference storage and offline preparation are unavailable", async ({ context, page }) => {
  await context.addInitScript(() => {
    const originalGetItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function getItem(key: string) {
      if (key === "routecraft:keep-screen-awake") {
        throw new DOMException("Storage access denied", "SecurityError");
      }
      return originalGetItem.call(this, key);
    };
  });
  await page.goto("/offline");
  await page.waitForFunction(async () => (await indexedDB.databases()).some((database) => database.name === "routecraft"));
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const point = (id: string, name: string, lat: number, lon: number) => ({
      id,
      inputValue: name,
      displayName: name,
      originalAddress: name,
      coordinates: { lat, lon },
      metadata: {},
      priority: "normal",
      orderConstraint: "none",
      serviceDurationMinutes: 0,
    });
    const optimized = {
      orderedPointIndexes: [0, 2, 1],
      durationSeconds: 1_000,
      distanceMeters: 12_000,
      optimizationMode: "balanced",
      algorithm: "road-matrix-multistart-2opt",
      optimalityStatus: "best-found",
      calculationTimeMs: 5,
      improvementsFound: 1,
    };
    const geometry = {
      coordinates: [[76.9, 43.2], [76.92, 43.22], [76.91, 43.21]],
      durationSeconds: 1_000,
      distanceMeters: 12_000,
      navigationSteps: [{
        distanceMeters: 5_000,
        durationSeconds: 400,
        name: "Тестовая дорога",
        maneuver: { type: "turn", modifier: "right", location: [76.92, 43.22] },
      }],
    };
    const transaction = database.transaction("appMetadata", "readwrite");
    transaction.objectStore("appMetadata").put({
      key: "plannerSnapshot",
      version: 1,
      savedAt: Date.now(),
      start: point("start", "Тестовый старт", 43.2, 76.9),
      stops: [
        point("stop-1", "Первая остановка", 43.21, 76.91),
        point("stop-2", "Вторая остановка", 43.22, 76.92),
      ],
      routeMode: "free-finish",
      optimizationMode: "balanced",
      objective: "balanced",
      precedence: [],
      result: {
        currentOrder: [0, 1, 2],
        current: { durationSeconds: 1_100, distanceMeters: 13_000 },
        optimized,
        currentGeometry: null,
        optimizedGeometry: geometry,
        pointCount: 3,
        objective: "balanced",
      },
    });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });

  await page.goto("/");
  const settings = page.getByRole("region", { name: "Настройки перед поездкой" });
  await expect(settings).toBeVisible();
  await expect(settings.getByRole("switch", { name: "Не выключать экран во время поездки" })).toBeVisible();
  const startButton = page.getByRole("button", { name: "Начать поездку" });
  await expect(startButton).toBeVisible();
  await startButton.click();

  await expect(page).toHaveURL(/\/trip$/);
  await expect(page.getByText("Вторая остановка").first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Настройки перед поездкой" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("activeTrip", "readonly");
    const record = await new Promise<{ trip?: { status?: string } } | undefined>((resolve, reject) => {
      const request = transaction.objectStore("activeTrip").get("active");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return record?.trip?.status;
  })).toBe("in-progress");

  await page.getByRole("button", { name: "Все остановки и действия" }).click();
  await page.getByRole("button", { name: "Пропустить", exact: true }).click();
  await page.getByRole("button", { name: "Пропустить", exact: true }).click();
  await expect(page.getByText("Все остановки завершены")).toBeVisible();

  await page.getByRole("button", { name: "Завершить поездку", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Поездка завершена" })).toBeVisible();
  await page.getByRole("link", { name: "Спланировать новый маршрут" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("У вас есть незавершенная поездка")).toHaveCount(0);
});
