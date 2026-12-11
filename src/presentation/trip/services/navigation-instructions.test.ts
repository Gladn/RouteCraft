import { describe, expect, it } from "vitest";
import { getNavigationInstruction } from "./navigation-instructions";

describe("navigation instructions", () => {
  it("переводит правый поворот в понятную подсказку", () => {
    expect(getNavigationInstruction({
      distanceMeters: 100,
      durationSeconds: 10,
      name: "улица Мира",
      maneuver: { type: "turn", modifier: "right", location: [37, 55] },
    })).toEqual({ direction: "right", title: "Поверните направо", roadName: "улица Мира" });
  });

  it("показывает номер съезда с круга", () => {
    expect(getNavigationInstruction({
      distanceMeters: 50,
      durationSeconds: 8,
      name: "",
      maneuver: { type: "roundabout", location: [37, 55], exit: 2 },
    }).title).toBe("На круге выберите 2-й съезд");
  });
});
