import { describe, expect, it } from "vitest";
import type { DriverPosition } from "@/domain/trip/types";
import {
  classifyGeolocationError,
  getGeolocationMessage,
  getInitialGeolocationStatus,
  isLiveTripPosition,
} from "./geolocation-state";

const position: DriverPosition = {
  lat: 43.25,
  lon: 76.95,
  recordedAt: "2026-07-15T10:00:00.000Z",
};

describe("trip geolocation state", () => {
  it("translates denied permission into manual mode", () => {
    expect(classifyGeolocationError(1)).toBe("denied");
    expect(getGeolocationMessage("denied", false)).toContain("ручном режиме");
  });

  it("keeps the trip usable when geolocation is unsupported", () => {
    expect(getInitialGeolocationStatus(false)).toBe("unsupported");
    expect(getGeolocationMessage("unsupported", false)).toContain("маршрут работает");
  });

  it("accepts only a fresh position from an active GPS watch", () => {
    const now = Date.parse("2026-07-15T10:00:20.000Z");
    expect(isLiveTripPosition("active", position, now)).toBe(true);
    expect(isLiveTripPosition("unavailable", position, now)).toBe(false);
  });

  it("does not use a stored stale position for active guidance", () => {
    const now = Date.parse("2026-07-15T10:01:00.000Z");
    expect(isLiveTripPosition("active", position, now)).toBe(false);
  });
});
