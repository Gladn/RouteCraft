import { describe, expect, it } from "vitest";
import {
  addTripStop,
  buildRemainingRoutePlan,
  completeCurrentStop,
  finishTrip,
  getCurrentStop,
  getRemainingStops,
  getRerouteStart,
  getTripProgress,
  getActiveRouteLeg,
  shouldSuggestArrival,
  skipCurrentStop,
  skipPendingStop,
  startTrip,
  undoLastStopAction,
  updateTripLocation,
  updateTripCameraState,
  applyRemainingRoute,
} from "./trip-state";

const at = "2026-07-13T12:00:00.000Z";
const later = "2026-07-13T12:05:00.000Z";

function createTrip() {
  return startTrip({
    id: "trip-1",
    routeMode: "free-finish",
    optimizationMode: "balanced",
    source: { routePointId: "start", displayName: "Старт", coordinates: { lat: 55, lon: 37 } },
    orderedStops: [
      { routePointId: "a", displayName: "A", coordinates: { lat: 55.001, lon: 37 } },
      { routePointId: "b", displayName: "B", coordinates: { lat: 55.01, lon: 37.01 } },
      { routePointId: "c", displayName: "C", coordinates: { lat: 55.02, lon: 37.02 } },
    ],
    routeDurationSeconds: 1200,
    routeDistanceMeters: 9000,
    routeGeometry: [[37, 55], [37.02, 55.02]],
    startedAt: at,
  });
}

describe("trip state", () => {
  it("startTrip создает активную поездку", () => {
    const trip = createTrip();
    expect(trip.status).toBe("in-progress");
    expect(trip.startedAt).toBe(at);
    expect(trip.stops).toHaveLength(3);
  });

  it("при старте ровно одна остановка становится current", () => {
    expect(createTrip().stops.filter((stop) => stop.status === "current")).toHaveLength(1);
  });

  it("completeCurrentStop сохраняет посещенную остановку", () => {
    const trip = completeCurrentStop(createTrip(), later);
    expect(trip.stops[0]).toMatchObject({ status: "completed", completedAt: later });
  });

  it("после complete следующая pending становится current", () => {
    const trip = completeCurrentStop(createTrip(), later);
    expect(getCurrentStop(trip)?.routePointId).toBe("b");
  });

  it("после complete переключает active leg без нового OSRM-запроса", () => {
    const before = createTrip();
    const previousLeg = getActiveRouteLeg(before);
    const after = completeCurrentStop(before, later);
    expect(getActiveRouteLeg(after)?.toStopId).toBe(after.currentStopId);
    expect(after.activeLegId).not.toBe(previousLeg?.id);
    expect(after.routeMapRevision).toBe(before.routeMapRevision);
  });

  it("preview будущей точки сохраняет фактическую текущую остановку", () => {
    const before = createTrip();
    const future = before.stops[2];
    const preview = updateTripCameraState(before, "stop-detail", future.id, later);
    expect(preview.currentStopId).toBe(before.currentStopId);
    expect(preview).toMatchObject({ cameraMode: "stop-detail", selectedStopId: future.id });
  });

  it("skipCurrentStop отличает пропуск от посещения", () => {
    const trip = skipCurrentStop(createTrip(), later);
    expect(trip.stops[0]).toMatchObject({ status: "skipped", skippedAt: later, completedAt: null });
  });

  it("completed не входит в remaining stops", () => {
    const trip = completeCurrentStop(createTrip(), later);
    expect(getRemainingStops(trip).map((stop) => stop.routePointId)).toEqual(["b", "c"]);
  });

  it("skipped не входит в remaining stops", () => {
    const trip = skipCurrentStop(createTrip(), later);
    expect(getRemainingStops(trip).map((stop) => stop.routePointId)).toEqual(["b", "c"]);
  });

  it("rerouting использует только current и pending", () => {
    const trip = completeCurrentStop(createTrip(), later);
    expect(buildRemainingRoutePlan(trip).stops.map((stop) => stop.routePointId)).toEqual(["b", "c"]);
  });

  it("fixed finish остается последним при rerouting", () => {
    const base = createTrip();
    const trip = {
      ...base,
      routeMode: "fixed-finish" as const,
      stops: base.stops.map((stop, index) => ({ ...stop, lockedAsFinal: index === 2 })),
    };
    const plan = buildRemainingRoutePlan(trip);
    expect(plan.routeMode).toBe("fixed-finish");
    expect(plan.stops.at(-1)?.routePointId).toBe("c");
  });

  it("round-trip создает отдельную финальную цель возврата к старту", () => {
    const trip = startTrip({
      id: "round",
      routeMode: "round-trip",
      optimizationMode: "balanced",
      source: { routePointId: "s", displayName: "Старт", coordinates: { lat: 1, lon: 1 } },
      orderedStops: [
        { routePointId: "a", displayName: "A", coordinates: { lat: 2, lon: 2 } },
        {
          routePointId: "s",
          displayName: "Возвращение: Старт",
          coordinates: { lat: 1, lon: 1 },
          kind: "return-to-start",
          lockedAsFinal: true,
        },
      ],
      routeDurationSeconds: 100,
      routeDistanceMeters: 200,
      routeGeometry: [],
      startedAt: at,
    });
    expect(trip.stops.at(-1)).toMatchObject({ kind: "return-to-start", lockedAsFinal: true });
    expect(buildRemainingRoutePlan(trip).stops.at(-1)?.kind).toBe("return-to-start");
  });

  it("добавляет новую pending остановку", () => {
    const trip = addTripStop(createTrip(), {
      id: "new",
      routePointId: "new-point",
      displayName: "Новая",
      coordinates: { lat: 56, lon: 38 },
    }, later);
    expect(trip.stops.find((stop) => stop.id === "new")?.status).toBe("pending");
  });

  it("новая остановка участвует в rerouting", () => {
    const trip = addTripStop(createTrip(), {
      id: "new",
      routePointId: "new-point",
      displayName: "Новая",
      coordinates: { lat: 56, lon: 38 },
    }, later);
    expect(buildRemainingRoutePlan(trip).stops.some((stop) => stop.id === "new")).toBe(true);
  });

  it("undo восстанавливает completed как current", () => {
    const trip = undoLastStopAction(completeCurrentStop(createTrip(), later));
    expect(getCurrentStop(trip)?.routePointId).toBe("a");
    expect(trip.stops[0].completedAt).toBeNull();
  });

  it("undo восстанавливает skipped как current", () => {
    const trip = undoLastStopAction(skipCurrentStop(createTrip(), later));
    expect(getCurrentStop(trip)?.routePointId).toBe("a");
    expect(trip.stops[0].skippedAt).toBeNull();
  });

  it("undo пропуска pending возвращает ее в pending, не меняя current", () => {
    const base = createTrip();
    const pendingId = base.stops[1].id;
    const trip = undoLastStopAction(skipPendingStop(base, pendingId, later));
    expect(getCurrentStop(trip)?.routePointId).toBe("a");
    expect(trip.stops.find((stop) => stop.id === pendingId)?.status).toBe("pending");
  });

  it("arrival suggestion срабатывает в пределах 100 метров", () => {
    const trip = updateTripLocation(createTrip(), {
      lat: 55.0005,
      lon: 37,
      recordedAt: later,
    });
    expect(shouldSuggestArrival(trip)).toBe(true);
  });

  it("arrival suggestion не завершает остановку автоматически", () => {
    const trip = updateTripLocation(createTrip(), {
      lat: 55.0005,
      lon: 37,
      recordedAt: later,
    });
    expect(shouldSuggestArrival(trip)).toBe(true);
    expect(getCurrentStop(trip)?.status).toBe("current");
  });

  it("arrival suggestion не доверяет слишком неточной GPS-позиции", () => {
    const trip = updateTripLocation(createTrip(), {
      lat: 55.0005,
      lon: 37,
      accuracyMeters: 220,
      recordedAt: later,
    });
    expect(shouldSuggestArrival(trip)).toBe(false);
  });

  it("без GPS rerouting начинается с последней посещенной точки", () => {
    const trip = completeCurrentStop(createTrip(), later);
    expect(getRerouteStart(trip)).toEqual({ lat: 55.001, lon: 37 });
  });

  it("без GPS и истории rerouting начинается с исходного старта", () => {
    expect(getRerouteStart(createTrip())).toEqual({ lat: 55, lon: 37 });
  });

  it("после обработки всех остановок поездка готова к завершению", () => {
    let trip = createTrip();
    trip = completeCurrentStop(trip, later);
    trip = completeCurrentStop(trip, later);
    trip = completeCurrentStop(trip, later);
    expect(getTripProgress(trip).remaining).toBe(0);
    expect(getCurrentStop(trip)).toBeNull();
    expect(finishTrip(trip, later).status).toBe("completed");
  });

  it("сохраняет ограничения, GPS и параметры оптимизации в snapshot", () => {
    const trip = startTrip({
      id: "snapshot",
      routeMode: "fixed-finish",
      optimizationMode: "balanced",
      objective: "shortest",
      plannedStartAt: at,
      precedence: [{ beforeStopId: "a", afterStopId: "c" }],
      source: { routePointId: "start", displayName: "Старт", originalAddress: "ул. Стартовая, 1", coordinates: { lat: 55, lon: 37 } },
      orderedStops: [
        { routePointId: "a", displayName: "Клиент A", originalAddress: "Адрес A", coordinates: { lat: 55.1, lon: 37.1 }, priority: "high", timeWindow: { start: "12:00", end: "13:00" }, serviceDurationMinutes: 10 },
        { routePointId: "c", displayName: "C", coordinates: { lat: 55.2, lon: 37.2 }, orderConstraint: "fixed-position", fixedPosition: 2, lockedAsFinal: true },
      ],
      routeDurationSeconds: 100,
      routeDistanceMeters: 200,
      routeGeometry: [[37, 55], [37.2, 55.2]],
      startedAt: at,
    });
    const positioned = updateTripLocation(trip, { lat: 55.05, lon: 37.05, recordedAt: later });
    expect(positioned).toMatchObject({ objective: "shortest", plannedStartAt: at, precedence: [{ beforeStopId: "a", afterStopId: "c" }], currentLocation: { lat: 55.05 } });
    expect(positioned.stops[0]).toMatchObject({ originalAddress: "Адрес A", priority: "high", timeWindow: { start: "12:00", end: "13:00" }, serviceDurationMinutes: 10 });
    expect(positioned.stops[1]).toMatchObject({ orderConstraint: "fixed-position", fixedPosition: 2 });
  });

  it("replaces old ETA after reroute", () => {
    const base = {
      ...createTrip(),
      stops: createTrip().stops.map((stop, index) => ({
        ...stop,
        ...(index === 0 ? { displayName: "ИП Садыков", originalAddress: "ул. Абая, 127" } : {}),
        estimatedArrivalAt: at,
      })),
    };
    const rerouted = applyRemainingRoute(
      base,
      base.stops.map((stop) => stop.id),
      [[37, 55], [37.02, 55.02]],
      900,
      8_000,
      [],
      { [base.stops[0].id]: later },
      later,
    );
    expect(rerouted.stops[0].estimatedArrivalAt).toBe(later);
    expect(rerouted.stops[0]).toMatchObject({
      displayName: "ИП Садыков",
      originalAddress: "ул. Абая, 127",
    });
    expect(rerouted.stops[1].estimatedArrivalAt).toBeUndefined();
    expect(rerouted.stops[2].estimatedArrivalAt).toBeUndefined();
  });
});
