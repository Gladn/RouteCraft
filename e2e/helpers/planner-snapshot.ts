import type { Page } from "@playwright/test";

export async function seedVisualPlannerRoute(page: Page): Promise<void> {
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
    const points = [
      point("start", "Алматы — старт", .18, .16),
      point("stop-1", "Улица Абая", .32, .28),
      point("stop-2", "Центральный парк", .43945, .43945),
      point("stop-3", "Главный склад", .66, .7),
      point("stop-4", "Финиш", .82, .86),
    ];
    const coordinates: [number, number][] = [
      [.16, .18], [.3, .18], [.28, .32],
      [.28, .45], [.43945, .43945], [.6, .48],
      [.7, .66], [.7, .78], [.86, .82],
    ];
    const optimized = {
      orderedPointIndexes: [0, 1, 2, 3, 4],
      durationSeconds: 2_400,
      distanceMeters: 28_000,
      optimizationMode: "balanced",
      algorithm: "road-matrix-multistart-2opt",
      optimalityStatus: "best-found",
      calculationTimeMs: 8,
      improvementsFound: 2,
    };
    const geometry = { coordinates, durationSeconds: 2_400, distanceMeters: 28_000, navigationSteps: [] };
    const transaction = database.transaction("appMetadata", "readwrite");
    transaction.objectStore("appMetadata").put({
      key: "plannerSnapshot",
      version: 1,
      savedAt: Date.now(),
      start: points[0],
      stops: points.slice(1),
      routeMode: "free-finish",
      optimizationMode: "balanced",
      objective: "balanced",
      precedence: [],
      result: {
        currentOrder: [0, 1, 2, 3, 4],
        current: { durationSeconds: 2_700, distanceMeters: 31_000 },
        optimized,
        currentGeometry: { ...geometry, coordinates: [...coordinates].reverse() },
        optimizedGeometry: geometry,
        pointCount: 5,
        objective: "balanced",
      },
    });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
}
