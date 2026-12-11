import { describe, expect, it, vi } from "vitest";
import {
  mapOsrmNavigationStep,
  normalizeOsrmLaneIndication,
  selectManeuverIntersection,
} from "./osrm-navigation-step.mapper";
import type { OsrmRouteStepDto } from "./osrm-route.dto";

function step(intersections?: OsrmRouteStepDto["intersections"]): OsrmRouteStepDto {
  return {
    distance: 120,
    duration: 20,
    name: "Абая",
    maneuver: { type: "turn", modifier: "right", location: [76.9, 43.2] },
    intersections,
  };
}

describe("OSRM lane mapper", () => {
  it("parses a single right lane", () => {
    const mapped = mapOsrmNavigationStep(step([{ location: [76.9, 43.2], lanes: [{ indications: ["right"], valid: true }] }]), "s1");
    expect(mapped.lanes?.[0].indications).toEqual(["right"]);
  });

  it("preserves several lanes in provider order", () => {
    const mapped = mapOsrmNavigationStep(step([{ location: [76.9, 43.2], lanes: [
      { indications: ["left"], valid: false },
      { indications: ["straight"], valid: true },
      { indications: ["right"], valid: true },
    ] }]), "s2");
    expect(mapped.lanes?.map((lane) => lane.indications[0])).toEqual(["left", "straight", "right"]);
  });

  it("keeps multiple indications inside one lane", () => {
    const mapped = mapOsrmNavigationStep(step([{ location: [76.9, 43.2], lanes: [{ indications: ["straight", "right"], valid: true }] }]), "s3");
    expect(mapped.lanes?.[0].indications).toEqual(["straight", "right"]);
  });

  it("separates valid and invalid lanes", () => {
    const mapped = mapOsrmNavigationStep(step([{ location: [76.9, 43.2], lanes: [
      { indications: ["left"], valid: false },
      { indications: ["right"], valid: true },
    ] }]), "s4");
    expect(mapped.lanes?.map((lane) => [lane.validity, lane.isValid])).toEqual([
      ["invalid", false], ["valid", true],
    ]);
  });

  it("retains active when the provider supplies it", () => {
    const mapped = mapOsrmNavigationStep(step([{ location: [76.9, 43.2], lanes: [{ indications: ["right"], valid: true, active: true }] }]), "s5");
    expect(mapped.lanes?.[0].isActive).toBe(true);
  });

  it("represents missing validity as unknown", () => {
    const mapped = mapOsrmNavigationStep(step([{ location: [76.9, 43.2], lanes: [{ indications: ["right"] }] }]), "s6");
    expect(mapped.lanes?.[0]).toMatchObject({ validity: "unknown", isValid: false });
  });

  it("normalizes OSRM indications with spaces", () => {
    expect(["slight left", "sharp left", "slight right", "sharp right"].map(normalizeOsrmLaneIndication))
      .toEqual(["slight-left", "sharp-left", "slight-right", "sharp-right"]);
  });

  it("ignores and safely logs an unknown indication", () => {
    const logger = vi.spyOn(console, "info").mockImplementation(() => undefined);
    expect(normalizeOsrmLaneIndication("merge mysteriously")).toBeNull();
    expect(logger).toHaveBeenCalledWith(expect.stringContaining("lane_guidance_unknown_indication"));
    logger.mockRestore();
  });

  it("omits lane guidance when lanes are absent", () => {
    expect(mapOsrmNavigationStep(step([{ location: [76.9, 43.2] }]), "s8").lanes).toBeUndefined();
  });

  it("chooses only the intersection at the maneuver location", () => {
    const intermediate = { location: [76.89, 43.19] as [number, number], lanes: [{ indications: ["left"], valid: true }] };
    const maneuver = { location: [76.90001, 43.20001] as [number, number], lanes: [{ indications: ["right"], valid: true }] };
    expect(selectManeuverIntersection([intermediate, maneuver], [76.9, 43.2])).toBe(maneuver);
    expect(mapOsrmNavigationStep(step([intermediate, maneuver]), "s9").lanes?.[0].indications).toEqual(["right"]);
  });

  it("does not guess when no intersection confidently matches", () => {
    const far = { location: [77, 44] as [number, number], lanes: [{ indications: ["right"], valid: true }] };
    expect(mapOsrmNavigationStep(step([far]), "s10").lanes).toBeUndefined();
  });
});
