import type { OptimizationMode, RouteObjective } from "@/domain/route/optimization/types";
import type { GeoPoint, RouteMode, RouteNavigationStep } from "@/domain/route/route.types";
import type {
  PrecedenceConstraint,
  StopMetadata,
  StopOrderConstraint,
  StopPriority,
  TimeWindow,
} from "@/domain/route/stop.types";
import type { RouteLeg } from "./route-legs";

export type TripStatus = "in-progress" | "completed" | "cancelled";
export type TripStopStatus = "pending" | "current" | "completed" | "skipped";
export type TripStopKind = "destination" | "return-to-start";
export type RouteCameraMode = "overview" | "next-leg" | "stop-detail" | "manual" | "follow-gps";

export type DriverPosition = GeoPoint & {
  accuracyMeters?: number;
  headingDegrees?: number;
  speedMetersPerSecond?: number;
  recordedAt: string;
};

export type TripStop = {
  id: string;
  routePointId: string;
  originalSequence: number;
  currentSequence: number;
  displayName: string;
  originalAddress?: string;
  coordinates: GeoPoint;
  status: TripStopStatus;
  kind: TripStopKind;
  lockedAsFinal: boolean;
  completedAt: string | null;
  skippedAt: string | null;
  metadata?: StopMetadata;
  priority?: StopPriority;
  orderConstraint?: StopOrderConstraint;
  fixedPosition?: number;
  processedAtSequence?: number;
  processedBeforeFixedStopIds?: string[];
  timeWindow?: TimeWindow;
  serviceDurationMinutes?: number;
  estimatedArrivalAt?: string;
};

export type TripLastAction = {
  type: "completed" | "skipped";
  stopId: string;
  previousStatus: "current" | "pending";
  occurredAt: string;
};

export type ActiveTrip = {
  id: string;
  revision: number;
  status: TripStatus;
  routeMode: RouteMode;
  optimizationMode: OptimizationMode;
  objective?: RouteObjective;
  plannedStartAt?: string;
  precedence?: PrecedenceConstraint[];
  source: {
    routePointId: string;
    displayName: string;
    originalAddress?: string;
    coordinates: GeoPoint;
  };
  startedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  updatedAt: string;
  currentStopId: string | null;
  stops: TripStop[];
  currentLocation?: DriverPosition;
  originalRouteDurationSeconds: number;
  originalRouteDistanceMeters: number;
  remainingRouteDurationSeconds: number;
  remainingRouteDistanceMeters: number;
  remainingGeometry: [number, number][];
  remainingNavigationSteps?: RouteNavigationStep[];
  routeGeometry?: [number, number][];
  routeLegs?: RouteLeg[];
  activeLegId?: string | null;
  routeMapRevision?: string;
  cameraMode?: RouteCameraMode;
  selectedStopId?: string | null;
  rebuildCount: number;
  navigationState?: {
    isOffRoute: boolean;
    distanceFromRouteMeters: number;
    detectedAt: string | null;
  };
  offlineMapRegionId?: string;
  lastAction?: TripLastAction;
};

export type StartTripStopInput = {
  routePointId: string;
  displayName: string;
  originalAddress?: string;
  coordinates: GeoPoint;
  kind?: TripStopKind;
  lockedAsFinal?: boolean;
  metadata?: StopMetadata;
  priority?: StopPriority;
  orderConstraint?: StopOrderConstraint;
  fixedPosition?: number;
  timeWindow?: TimeWindow;
  serviceDurationMinutes?: number;
  estimatedArrivalAt?: string;
};

export type StartTripInput = {
  id: string;
  routeMode: RouteMode;
  optimizationMode: OptimizationMode;
  objective?: RouteObjective;
  plannedStartAt?: string;
  precedence?: PrecedenceConstraint[];
  source: ActiveTrip["source"];
  orderedStops: StartTripStopInput[];
  routeDurationSeconds: number;
  routeDistanceMeters: number;
  routeGeometry: [number, number][];
  routeNavigationSteps?: RouteNavigationStep[];
  routeMapRevision?: string;
  startedAt?: string;
};

export type NewTripStopInput = {
  id: string;
  routePointId: string;
  displayName: string;
  originalAddress?: string;
  coordinates: GeoPoint;
};

export type TripProgress = {
  total: number;
  completed: number;
  skipped: number;
  remaining: number;
};

export type RemainingRoutePlan = {
  start: GeoPoint;
  stops: TripStop[];
  routeMode: "free-finish" | "fixed-finish";
  optimizationMode: OptimizationMode;
  objective: RouteObjective;
  plannedStartAt: string;
  precedence: PrecedenceConstraint[];
};
