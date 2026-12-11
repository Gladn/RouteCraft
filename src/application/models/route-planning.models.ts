import type {
  GeoPoint,
  RouteGeometryResult,
  RouteMode,
  RouteTotals,
} from "@/domain/route/route.types";
import type { RouteSchedule } from "@/domain/route/schedule";
import type { PrecedenceConstraint, RouteStopOptions } from "@/domain/route/stop.types";
import type {
  OptimizationMode,
  OptimizationResult,
  RouteObjective,
} from "@/domain/route/optimization/types";

export type OptimizeRouteRequest = {
  start: GeoPoint;
  destinations: GeoPoint[];
  fixedFinish?: GeoPoint;
  routeMode: RouteMode;
  optimizationMode: OptimizationMode;
  objective?: RouteObjective;
  stops?: RouteStopOptions[];
  precedence?: PrecedenceConstraint[];
  plannedStartAt?: string;
};

export type RouteVariant = {
  id: string;
  objective: RouteObjective;
  optimized: OptimizationResult;
  geometry: RouteGeometryResult;
  schedule: RouteSchedule | null;
};

export type RoutePlanningResult = {
  currentOrder: number[];
  current: RouteTotals | null;
  optimized: OptimizationResult;
  currentGeometry: RouteGeometryResult | null;
  optimizedGeometry: RouteGeometryResult;
  pointCount: number;
  objective?: RouteObjective;
  activeVariantId?: string;
  variants?: RouteVariant[];
  plannedStartAt?: string;
};
