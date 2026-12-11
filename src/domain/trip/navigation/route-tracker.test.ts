import { describe, expect, it } from "vitest";
import type { DriverPosition } from "../types";
import { createRouteTrackingModel, trackRoutePosition } from "./route-tracker";

const geometry: [number, number][] = [
  [37, 55],
  [37.01, 55],
  [37.02, 55],
];

const position = (lon: number, lat = 55): DriverPosition => ({
  lon,
  lat,
  recordedAt: "2026-07-13T12:00:00.000Z",
});

describe("route tracker", () => {
  it("делит геометрию на пройденную и оставшуюся части", () => {
    const model = createRouteTrackingModel(geometry, 1_280, 120, []);
    expect(model).not.toBeNull();
    const tracking = trackRoutePosition(model!, position(37.01));
    expect(tracking.progressRatio).toBeCloseTo(0.5, 1);
    expect(tracking.remainingDistanceMeters).toBeCloseTo(640, -1);
    expect(tracking.traveledGeometry.at(-1)?.[0]).toBeCloseTo(37.01, 4);
    expect(tracking.remainingGeometry[0][0]).toBeCloseTo(37.01, 4);
  });

  it("показывает ближайший еще не пройденный маневр", () => {
    const model = createRouteTrackingModel(geometry, 1_280, 120, [{
      distanceMeters: 640,
      durationSeconds: 60,
      name: "улица Мира",
      maneuver: { type: "turn", modifier: "right", location: [37.01, 55] },
    }, {
      distanceMeters: 0,
      durationSeconds: 0,
      name: "",
      maneuver: { type: "arrive", location: [37.02, 55] },
    }]);

    const beforeTurn = trackRoutePosition(model!, position(37.005));
    expect(beforeTurn.nextManeuver?.step.maneuver.type).toBe("turn");
    expect(beforeTurn.nextManeuver?.distanceMeters).toBeGreaterThan(250);

    const afterTurn = trackRoutePosition(model!, position(37.011));
    expect(afterTurn.nextManeuver?.step.maneuver.type).toBe("arrive");
  });

  it("определяет заметное отклонение от маршрута", () => {
    const model = createRouteTrackingModel(geometry, 1_280, 120, []);
    expect(trackRoutePosition(model!, position(37.01, 55.01)).isOffRoute).toBe(true);
  });

  it("не возвращает уже пройденный шаг при скачке GPS назад", () => {
    const model = createRouteTrackingModel(geometry, 1_280, 120, [{
      id: "first-turn",
      distanceMeters: 640,
      durationSeconds: 60,
      name: "Первый поворот",
      maneuver: { type: "turn", modifier: "right", location: [37.01, 55] },
    }, {
      id: "arrival",
      distanceMeters: 0,
      durationSeconds: 0,
      name: "",
      maneuver: { type: "arrive", location: [37.02, 55] },
    }]);
    const afterTurn = trackRoutePosition(model!, position(37.012));
    const gpsJumpBack = trackRoutePosition(model!, position(37.004), afterTurn);
    expect(gpsJumpBack.nextManeuver?.step.id).toBe("arrival");
    expect(gpsJumpBack.routeOffsetMeters).toBeGreaterThanOrEqual(afterTurn.routeOffsetMeters);
  });
});
