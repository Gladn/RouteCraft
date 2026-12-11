import { devices, expect, test } from "@playwright/test";

test.use({ ...devices["Pixel 7"] });

test("restores lane guidance offline and reacquires/releases Wake Lock", async ({ context, page }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 43.199, longitude: 76.899 });
  await context.addInitScript(() => {
    type MockState = {
      requests: number;
      releases: number;
      visibility: DocumentVisibilityState;
      sentinel: (EventTarget & { released: boolean; release(): Promise<void> }) | null;
    };
    const state: MockState = { requests: 0, releases: 0, visibility: "visible", sentinel: null };
    class MockSentinel extends EventTarget {
      released = false;
      async release() {
        if (this.released) return;
        this.released = true;
        state.releases += 1;
        this.dispatchEvent(new Event("release"));
      }
    }
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          state.requests += 1;
          const sentinel = new MockSentinel();
          state.sentinel = sentinel;
          return sentinel;
        },
      },
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state.visibility,
    });
    Object.assign(window, {
      __routeCraftWakeLockMock: state,
      __setRouteCraftVisibility: async (visibility: DocumentVisibilityState) => {
        state.visibility = visibility;
        if (visibility === "hidden") await state.sentinel?.release();
        document.dispatchEvent(new Event("visibilitychange"));
        if (visibility === "visible") {
          window.dispatchEvent(new Event("pageshow"));
          window.dispatchEvent(new Event("focus"));
        }
      },
    });
  });

  await page.goto("/");
  await page.waitForFunction(async () => (await indexedDB.databases()).some((database) => database.name === "routecraft"));
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const now = new Date().toISOString();
    const trip = {
      id: "lane-wake-trip",
      revision: 1,
      status: "in-progress",
      routeMode: "free-finish",
      optimizationMode: "balanced",
      objective: "fastest",
      source: { routePointId: "start", displayName: "Старт", coordinates: { lat: 43.197, lon: 76.897 } },
      startedAt: now,
      completedAt: null,
      cancelledAt: null,
      updatedAt: now,
      currentStopId: "stop-1",
      stops: [{
        id: "stop-1",
        routePointId: "destination",
        originalSequence: 1,
        currentSequence: 1,
        displayName: "Тестовая остановка",
        coordinates: { lat: 43.21, lon: 76.91 },
        status: "current",
        kind: "destination",
        lockedAsFinal: false,
        completedAt: null,
        skippedAt: null,
      }],
      currentLocation: { lat: 43.199, lon: 76.899, accuracyMeters: 10, speedMetersPerSecond: 8, recordedAt: now },
      originalRouteDurationSeconds: 600,
      originalRouteDistanceMeters: 2_000,
      remainingRouteDurationSeconds: 600,
      remainingRouteDistanceMeters: 2_000,
      remainingGeometry: [[76.897, 43.197], [76.9005, 43.2005], [76.91, 43.21]],
      remainingNavigationSteps: [{
        id: "turn-right",
        distanceMeters: 500,
        durationSeconds: 80,
        name: "улица Абая",
        maneuver: { type: "turn", modifier: "right", location: [76.9005, 43.2005] },
        lanes: [
          { indications: ["straight"], validity: "invalid", isValid: false },
          { indications: ["straight", "right"], validity: "valid", isValid: true, isActive: true },
        ],
      }, {
        id: "arrival",
        distanceMeters: 0,
        durationSeconds: 0,
        name: "",
        maneuver: { type: "arrive", location: [76.91, 43.21] },
      }],
      rebuildCount: 0,
    };
    const transaction = database.transaction("activeTrip", "readwrite");
    transaction.objectStore("activeTrip").put({ key: "active", version: 3, trip });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });

  await page.goto("/trip");
  await expect(page.getByTestId("lane-guidance")).toBeVisible();
  await expect(page.getByLabel(/Полоса 2: прямо или направо, подходит/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __routeCraftWakeLockMock: { requests: number } }).__routeCraftWakeLockMock.requests)).toBe(1);
  await expect(page.getByLabel("Настройки перед поездкой")).toHaveCount(0);

  await page.evaluate(() => (window as typeof window & { __setRouteCraftVisibility(value: DocumentVisibilityState): Promise<void> }).__setRouteCraftVisibility("hidden"));
  await page.waitForTimeout(1_100);
  await page.evaluate(() => (window as typeof window & { __setRouteCraftVisibility(value: DocumentVisibilityState): Promise<void> }).__setRouteCraftVisibility("visible"));
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __routeCraftWakeLockMock: { requests: number } }).__routeCraftWakeLockMock.requests)).toBe(2);

  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("lane-guidance")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __routeCraftWakeLockMock: { requests: number } }).__routeCraftWakeLockMock.requests)).toBe(1);
  await expect(page.locator("[data-voice-guidance], [data-speech-synthesis]")).toHaveCount(0);

  await page.getByRole("button", { name: /Все остановки и действия/ }).click();
  await page.getByRole("button", { name: /Завершить поездку раньше/ }).click();
  await page.getByRole("dialog", { name: "Завершить поездку раньше?" })
    .getByRole("button", { name: "Завершить поездку" })
    .click();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __routeCraftWakeLockMock: { releases: number } }).__routeCraftWakeLockMock.releases)).toBeGreaterThan(0);
});
