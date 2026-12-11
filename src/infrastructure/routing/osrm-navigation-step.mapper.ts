import type {
  GeoPoint,
  LaneIndication,
  RouteNavigationLane,
  RouteNavigationStep,
} from "@/domain/route/route.types";
import { haversineDistanceMeters } from "@/domain/route/optimization/fast/haversine";
import { trackClientEvent } from "@/infrastructure/observability/client-events";
import type { OsrmIntersectionDto, OsrmRouteStepDto } from "./osrm-route.dto";

const MANEUVER_INTERSECTION_TOLERANCE_METERS = 35;

const indicationAliases: Record<string, LaneIndication> = {
  left: "left",
  "slight left": "slight-left",
  "slight-left": "slight-left",
  "sharp left": "sharp-left",
  "sharp-left": "sharp-left",
  straight: "straight",
  "slight right": "slight-right",
  "slight-right": "slight-right",
  right: "right",
  "sharp right": "sharp-right",
  "sharp-right": "sharp-right",
  uturn: "uturn",
  "u-turn": "uturn",
};

function asPoint([lon, lat]: [number, number]): GeoPoint {
  return { lon, lat };
}

export function normalizeOsrmLaneIndication(value: string): LaneIndication | null {
  const normalized = indicationAliases[value.trim().toLowerCase()];
  if (normalized) return normalized;
  trackClientEvent("lane_guidance_unknown_indication", { indication: value.slice(0, 40) });
  return null;
}

export function selectManeuverIntersection(
  intersections: OsrmIntersectionDto[] | undefined,
  maneuverLocation: [number, number],
): OsrmIntersectionDto | null {
  const candidates = (intersections ?? [])
    .filter((intersection) => intersection.location && intersection.lanes?.length)
    .map((intersection) => ({
      intersection,
      distanceMeters: haversineDistanceMeters(
        asPoint(maneuverLocation),
        asPoint(intersection.location!),
      ),
    }))
    .filter(({ distanceMeters }) => distanceMeters <= MANEUVER_INTERSECTION_TOLERANCE_METERS)
    .sort((left, right) => left.distanceMeters - right.distanceMeters);

  return candidates[0]?.intersection ?? null;
}

function mapLane(lane: NonNullable<OsrmIntersectionDto["lanes"]>[number]): RouteNavigationLane {
  const indications = (lane.indications ?? [])
    .map(normalizeOsrmLaneIndication)
    .filter((indication): indication is LaneIndication => indication !== null);
  const validity = lane.valid === true ? "valid" : lane.valid === false ? "invalid" : "unknown";
  return {
    indications,
    validity,
    isValid: lane.valid === true,
    ...(typeof lane.active === "boolean" ? { isActive: lane.active } : {}),
  };
}

export function mapOsrmNavigationStep(step: OsrmRouteStepDto, id: string): RouteNavigationStep {
  const intersection = selectManeuverIntersection(step.intersections, step.maneuver.location);
  const lanes = intersection?.lanes?.map(mapLane);
  const hasUsefulLaneData = lanes?.some((lane) => lane.indications.length > 0);

  return {
    id,
    durationSeconds: step.duration,
    distanceMeters: step.distance,
    name: step.name,
    maneuver: {
      type: step.maneuver.type,
      modifier: step.maneuver.modifier,
      location: step.maneuver.location,
      bearingBefore: step.maneuver.bearing_before,
      bearingAfter: step.maneuver.bearing_after,
      exit: step.maneuver.exit,
    },
    ...(hasUsefulLaneData ? { lanes } : {}),
  };
}
