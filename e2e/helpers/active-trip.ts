import type { Page } from "@playwright/test";

export async function seedActiveTrip(page: Page): Promise<void> {
  await page.waitForFunction(async () => (await indexedDB.databases()).some((database) => database.name === "routecraft"));
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("routecraft", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const now = new Date().toISOString();
    const trip = {
      id: "resume-dialog-trip",
      revision: 1,
      status: "in-progress",
      routeMode: "free-finish",
      optimizationMode: "balanced",
      objective: "balanced",
      precedence: [],
      source: {
        routePointId: "start",
        displayName: "Текущий старт",
        originalAddress: "Текущий старт",
        coordinates: { lat: 43.2, lon: 76.9 },
      },
      startedAt: now,
      completedAt: null,
      cancelledAt: null,
      updatedAt: now,
      currentStopId: "current-stop",
      cameraMode: "follow-gps",
      selectedStopId: null,
      stops: [{
        id: "current-stop",
        routePointId: "current-stop-point",
        originalSequence: 1,
        currentSequence: 1,
        displayName: "Текущая доставка",
        originalAddress: "Текущий адрес, 10",
        coordinates: { lat: 43.22, lon: 76.92 },
        status: "current",
        kind: "destination",
        lockedAsFinal: false,
        completedAt: null,
        skippedAt: null,
        priority: "normal",
        orderConstraint: "none",
      }, {
        id: "future-stop",
        routePointId: "future-stop-point",
        originalSequence: 2,
        currentSequence: 2,
        displayName: "Следующая доставка",
        originalAddress: "Следующий адрес, 20",
        coordinates: { lat: 43.25, lon: 76.95 },
        status: "pending",
        kind: "destination",
        lockedAsFinal: false,
        completedAt: null,
        skippedAt: null,
        priority: "normal",
        orderConstraint: "none",
      }],
      originalRouteDurationSeconds: 1_200,
      originalRouteDistanceMeters: 4_000,
      remainingRouteDurationSeconds: 1_200,
      remainingRouteDistanceMeters: 4_000,
      routeGeometry: [[76.9, 43.2], [76.92, 43.22], [76.95, 43.25]],
      remainingGeometry: [[76.9, 43.2], [76.92, 43.22], [76.95, 43.25]],
      activeLegId: "leg-current",
      routeLegs: [{
        id: "leg-current",
        fromStopId: "start",
        toStopId: "current-stop",
        geometry: { type: "LineString", coordinates: [[76.9, 43.2], [76.92, 43.22]] },
        distanceMeters: 2_000,
        durationSeconds: 600,
        navigationSteps: [],
      }, {
        id: "leg-future",
        fromStopId: "current-stop",
        toStopId: "future-stop",
        geometry: { type: "LineString", coordinates: [[76.92, 43.22], [76.95, 43.25]] },
        distanceMeters: 2_000,
        durationSeconds: 600,
        navigationSteps: [],
      }],
      remainingNavigationSteps: [{
        distanceMeters: 2_000,
        durationSeconds: 600,
        name: "Текущая дорога",
        maneuver: { type: "depart", location: [76.9, 43.2] },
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
}
