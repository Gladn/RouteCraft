import type { RoutePlanningResult } from "./route-planning.models";
import type { OptimizationMode, RouteObjective } from "@/domain/route/optimization/types";
import type { PrecedenceConstraint, RouteStopOptions } from "@/domain/route/stop.types";
import type { GeoPoint, RouteMode } from "@/domain/route/route.types";

export type SavedRoutePoint = Omit<RouteStopOptions, "pointIndex"> & {
  inputValue: string;
  displayName: string;
  originalAddress?: string;
  coordinates: GeoPoint;
};

export type SavedRoute = {
  id: string;
  name?: string;
  createdAt: string;
  updatedAt: string;
  routeMode: RouteMode;
  optimizationMode: OptimizationMode;
  objective: RouteObjective;
  start: SavedRoutePoint;
  points: SavedRoutePoint[];
  precedence: PrecedenceConstraint[];
  plannedStartAt?: string;
  selectedOrder?: string[];
  result?: RoutePlanningResult;
};

export type PersistedRouteHistory = {
  version: 1;
  routes: SavedRoute[];
};
