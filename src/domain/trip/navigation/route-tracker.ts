import { haversineDistanceMeters } from "@/domain/route/optimization/fast/haversine";
import type { GeoPoint, RouteNavigationStep } from "@/domain/route/route.types";
import type { DriverPosition } from "../types";

type RouteCoordinate = [number, number];

type IndexedNavigationStep = {
  step: RouteNavigationStep;
  routeOffsetMeters: number;
};

export type RouteTrackingModel = {
  coordinates: RouteCoordinate[];
  segmentDistancesMeters: number[];
  cumulativeDistancesMeters: number[];
  geometryDistanceMeters: number;
  routeDistanceMeters: number;
  routeDurationSeconds: number;
  navigationSteps: IndexedNavigationStep[];
};

export type RouteTrackingState = {
  routeOffsetMeters: number;
  segmentIndex: number;
  navigationStepIndex: number | null;
  snappedLocation: RouteCoordinate;
  traveledGeometry: RouteCoordinate[];
  remainingGeometry: RouteCoordinate[];
  progressRatio: number;
  distanceFromRouteMeters: number;
  remainingDistanceMeters: number;
  remainingDurationSeconds: number;
  distanceToNextStopMeters: number | null;
  durationToNextStopSeconds: number | null;
  routeBearingDegrees: number;
  isOffRoute: boolean;
  nextManeuver: {
    step: RouteNavigationStep;
    stepIndex: number;
    distanceMeters: number;
  } | null;
};

type Projection = {
  coordinate: RouteCoordinate;
  segmentIndex: number;
  segmentRatio: number;
  distanceMeters: number;
  routeOffsetMeters: number;
};

const METERS_PER_DEGREE_LATITUDE = 111_320;
const PASSED_MANEUVER_TOLERANCE_METERS = 8;
const LOCAL_PROJECTION_WINDOW_SEGMENTS = 120;
const BACKWARD_JITTER_FLOOR_METERS = 35;

function asPoint([lon, lat]: RouteCoordinate): GeoPoint {
  return { lon, lat };
}

function projectToSegment(
  point: GeoPoint,
  start: RouteCoordinate,
  end: RouteCoordinate,
): Omit<Projection, "segmentIndex" | "routeOffsetMeters"> {
  const latitudeRadians = point.lat * Math.PI / 180;
  const metersPerDegreeLongitude = METERS_PER_DEGREE_LATITUDE * Math.cos(latitudeRadians);
  const segmentX = (end[0] - start[0]) * metersPerDegreeLongitude;
  const segmentY = (end[1] - start[1]) * METERS_PER_DEGREE_LATITUDE;
  const pointX = (point.lon - start[0]) * metersPerDegreeLongitude;
  const pointY = (point.lat - start[1]) * METERS_PER_DEGREE_LATITUDE;
  const squaredLength = segmentX * segmentX + segmentY * segmentY;
  const segmentRatio = squaredLength === 0
    ? 0
    : Math.max(0, Math.min(1, (pointX * segmentX + pointY * segmentY) / squaredLength));
  const projectedX = segmentX * segmentRatio;
  const projectedY = segmentY * segmentRatio;

  return {
    coordinate: [
      start[0] + (end[0] - start[0]) * segmentRatio,
      start[1] + (end[1] - start[1]) * segmentRatio,
    ],
    segmentRatio,
    distanceMeters: Math.hypot(pointX - projectedX, pointY - projectedY),
  };
}

function projectOnRoute(
  model: RouteTrackingModel,
  point: GeoPoint,
  minimumSegmentIndex = 0,
  maximumSegmentIndex = model.coordinates.length - 2,
  headingDegrees?: number,
): Projection {
  if (model.coordinates.length === 1) {
    return {
      coordinate: model.coordinates[0],
      segmentIndex: 0,
      segmentRatio: 0,
      distanceMeters: haversineDistanceMeters(point, asPoint(model.coordinates[0])),
      routeOffsetMeters: 0,
    };
  }

  let closest: Projection | null = null;
  const firstSegment = Math.min(
    Math.max(0, minimumSegmentIndex),
    Math.max(0, model.coordinates.length - 2),
  );
  const lastSegment = Math.min(
    Math.max(firstSegment, maximumSegmentIndex),
    Math.max(0, model.coordinates.length - 2),
  );

  for (let index = firstSegment; index <= lastSegment; index += 1) {
    const projection = projectToSegment(point, model.coordinates[index], model.coordinates[index + 1]);
    const candidate: Projection = {
      ...projection,
      segmentIndex: index,
      routeOffsetMeters: model.cumulativeDistancesMeters[index]
        + model.segmentDistancesMeters[index] * projection.segmentRatio,
    };
    const candidateHeadingDifference = typeof headingDegrees === "number"
      ? angularDifference(headingDegrees, bearingBetween(model.coordinates[index], model.coordinates[index + 1]))
      : Number.POSITIVE_INFINITY;
    const closestHeadingDifference = closest && typeof headingDegrees === "number"
      ? angularDifference(
          headingDegrees,
          bearingBetween(model.coordinates[closest.segmentIndex], model.coordinates[closest.segmentIndex + 1]),
        )
      : Number.POSITIVE_INFINITY;
    const isMeaningfullyCloser = !closest || candidate.distanceMeters < closest.distanceMeters - 8;
    const isHeadingPreferred = closest
      && Math.abs(candidate.distanceMeters - closest.distanceMeters) <= 8
      && candidateHeadingDifference < closestHeadingDifference;
    if (isMeaningfullyCloser || isHeadingPreferred) closest = candidate;
  }

  return closest ?? {
    coordinate: model.coordinates[0],
    segmentIndex: 0,
    segmentRatio: 0,
    distanceMeters: 0,
    routeOffsetMeters: 0,
  };
}

function retainProgressAfterBackwardJitter(
  liveProjection: Projection,
  previous: RouteTrackingState | undefined,
  position: DriverPosition,
): Projection {
  if (!previous) return liveProjection;
  const tolerance = Math.max(
    BACKWARD_JITTER_FLOOR_METERS,
    Math.min(100, (position.accuracyMeters ?? 0) * 2),
  );
  if (liveProjection.routeOffsetMeters >= previous.routeOffsetMeters - tolerance) return liveProjection;
  return {
    coordinate: previous.snappedLocation,
    segmentIndex: previous.segmentIndex,
    segmentRatio: 0,
    distanceMeters: liveProjection.distanceMeters,
    routeOffsetMeters: previous.routeOffsetMeters,
  };
}

function bearingBetween(start: RouteCoordinate, end: RouteCoordinate): number {
  const startLat = start[1] * Math.PI / 180;
  const endLat = end[1] * Math.PI / 180;
  const longitudeDelta = (end[0] - start[0]) * Math.PI / 180;
  const y = Math.sin(longitudeDelta) * Math.cos(endLat);
  const x = Math.cos(startLat) * Math.sin(endLat)
    - Math.sin(startLat) * Math.cos(endLat) * Math.cos(longitudeDelta);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function angularDifference(left: number, right: number): number {
  const difference = Math.abs((left - right) % 360);
  return Math.min(difference, 360 - difference);
}

function canDisplayManeuver(step: RouteNavigationStep): boolean {
  return step.maneuver.type !== "depart" && step.maneuver.type !== "notification";
}

export function createRouteTrackingModel(
  coordinates: RouteCoordinate[],
  routeDistanceMeters: number,
  routeDurationSeconds: number,
  steps: RouteNavigationStep[] = [],
): RouteTrackingModel | null {
  if (!coordinates.length) return null;
  const segmentDistancesMeters = coordinates.slice(0, -1).map((coordinate, index) => (
    haversineDistanceMeters(asPoint(coordinate), asPoint(coordinates[index + 1]))
  ));
  const cumulativeDistancesMeters = [0];
  segmentDistancesMeters.forEach((distance, index) => {
    cumulativeDistancesMeters[index + 1] = cumulativeDistancesMeters[index] + distance;
  });
  const baseModel: RouteTrackingModel = {
    coordinates,
    segmentDistancesMeters,
    cumulativeDistancesMeters,
    geometryDistanceMeters: cumulativeDistancesMeters.at(-1) ?? 0,
    routeDistanceMeters,
    routeDurationSeconds,
    navigationSteps: [],
  };

  let nextSearchSegment = 0;
  const navigationSteps = steps.map((step) => {
    const projection = projectOnRoute(baseModel, asPoint(step.maneuver.location), nextSearchSegment);
    nextSearchSegment = Math.max(nextSearchSegment, projection.segmentIndex);
    return { step, routeOffsetMeters: projection.routeOffsetMeters };
  });

  return { ...baseModel, navigationSteps };
}

export function trackRoutePosition(
  model: RouteTrackingModel,
  position: DriverPosition,
  previous?: RouteTrackingState,
): RouteTrackingState {
  const searchStart = previous ? Math.max(0, previous.segmentIndex - 2) : 0;
  const localProjection = projectOnRoute(
    model,
    position,
    searchStart,
    previous ? searchStart + LOCAL_PROJECTION_WINDOW_SEGMENTS : model.coordinates.length - 2,
    position.headingDegrees,
  );
  const localSearchMissThreshold = Math.max(150, (position.accuracyMeters ?? 0) * 3);
  const liveProjection = previous && localProjection.distanceMeters > localSearchMissThreshold
    ? projectOnRoute(model, position, searchStart, model.coordinates.length - 2, position.headingDegrees)
    : localProjection;
  const projection = retainProgressAfterBackwardJitter(liveProjection, previous, position);
  const geometryDistance = Math.max(1, model.geometryDistanceMeters);
  const progressRatio = Math.max(0, Math.min(1, projection.routeOffsetMeters / geometryDistance));
  const routeScale = model.routeDistanceMeters > 0
    ? model.routeDistanceMeters / geometryDistance
    : 1;
  let nextManeuverIndex = -1;
  const firstNavigationStep = previous?.navigationStepIndex ?? 0;
  for (let index = firstNavigationStep; index < model.navigationSteps.length; index += 1) {
    const candidate = model.navigationSteps[index];
    if (
      canDisplayManeuver(candidate.step)
      && candidate.routeOffsetMeters >= projection.routeOffsetMeters - PASSED_MANEUVER_TOLERANCE_METERS
    ) {
      nextManeuverIndex = index;
      break;
    }
  }
  const nextManeuver = nextManeuverIndex >= 0 ? model.navigationSteps[nextManeuverIndex] : null;
  const nextArrival = model.navigationSteps.find(({ step, routeOffsetMeters }) => (
    step.maneuver.type === "arrive"
    && routeOffsetMeters >= projection.routeOffsetMeters - PASSED_MANEUVER_TOLERANCE_METERS
  ));
  const nextCoordinate = model.coordinates[Math.min(
    projection.segmentIndex + 1,
    model.coordinates.length - 1,
  )];
  const offRouteThreshold = Math.max(75, (position.accuracyMeters ?? 0) * 1.5);

  return {
    routeOffsetMeters: projection.routeOffsetMeters,
    segmentIndex: projection.segmentIndex,
    navigationStepIndex: nextManeuverIndex >= 0 ? nextManeuverIndex : null,
    snappedLocation: projection.coordinate,
    traveledGeometry: [
      ...model.coordinates.slice(0, projection.segmentIndex + 1),
      projection.coordinate,
    ],
    remainingGeometry: [
      projection.coordinate,
      ...model.coordinates.slice(projection.segmentIndex + 1),
    ],
    progressRatio,
    distanceFromRouteMeters: projection.distanceMeters,
    remainingDistanceMeters: Math.max(0, model.routeDistanceMeters * (1 - progressRatio)),
    remainingDurationSeconds: Math.max(0, model.routeDurationSeconds * (1 - progressRatio)),
    distanceToNextStopMeters: nextArrival
      ? Math.max(0, (nextArrival.routeOffsetMeters - projection.routeOffsetMeters) * routeScale)
      : null,
    durationToNextStopSeconds: nextArrival
      ? Math.max(
          0,
          model.routeDurationSeconds
            * (nextArrival.routeOffsetMeters - projection.routeOffsetMeters)
            / geometryDistance,
        )
      : null,
    routeBearingDegrees: bearingBetween(projection.coordinate, nextCoordinate),
    isOffRoute: projection.distanceMeters > offRouteThreshold,
    nextManeuver: nextManeuver
      ? {
          step: nextManeuver.step,
          stepIndex: nextManeuverIndex,
          distanceMeters: Math.max(
            0,
            (nextManeuver.routeOffsetMeters - projection.routeOffsetMeters) * routeScale,
          ),
        }
      : null,
  };
}
