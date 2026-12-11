import { describe, expect, it } from "vitest";
import {
  ARRIVAL_SWIPE_THRESHOLD,
  calculateArrivalSwipeProgress,
  isArrivalSwipeComplete,
} from "./arrival-swipe";

describe("arrival swipe", () => {
  it("clamps drag progress to the track", () => {
    expect(calculateArrivalSwipeProgress(-20, 100)).toBe(0);
    expect(calculateArrivalSwipeProgress(45, 100)).toBe(0.45);
    expect(calculateArrivalSwipeProgress(130, 100)).toBe(1);
  });

  it("requires an intentional long swipe", () => {
    expect(isArrivalSwipeComplete(ARRIVAL_SWIPE_THRESHOLD - 0.01)).toBe(false);
    expect(isArrivalSwipeComplete(ARRIVAL_SWIPE_THRESHOLD)).toBe(true);
  });
});
