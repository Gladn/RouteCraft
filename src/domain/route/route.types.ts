export type GeoPoint = {
  lat: number;
  lon: number;
};

export type RouteMode = "free-finish" | "fixed-finish" | "round-trip";

export type RouteMatrixCell = {
  durationSeconds: number | null;
  distanceMeters: number | null;
};

export type RouteMatrix = RouteMatrixCell[][];

export type RouteTotals = {
  durationSeconds: number;
  distanceMeters: number;
};

export type RouteManeuver = {
  type: string;
  modifier?: string;
  location: [number, number];
  bearingBefore?: number;
  bearingAfter?: number;
  exit?: number;
};

export type LaneIndication =
  | "left"
  | "slight-left"
  | "sharp-left"
  | "straight"
  | "slight-right"
  | "right"
  | "sharp-right"
  | "uturn";

export type RouteNavigationLane = {
  indications: LaneIndication[];
  validity: "valid" | "invalid" | "unknown";
  isValid: boolean;
  isActive?: boolean;
};

export type RouteNavigationStep = {
  id?: string;
  distanceMeters: number;
  durationSeconds: number;
  name: string;
  maneuver: RouteManeuver;
  lanes?: RouteNavigationLane[];
};

export type RouteGeometryResult = {
  coordinates: [number, number][];
  durationSeconds: number;
  distanceMeters: number;
  navigationSteps?: RouteNavigationStep[];
};
