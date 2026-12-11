export type OsrmLaneDto = {
  indications?: string[];
  valid?: boolean;
  active?: boolean;
};

export type OsrmIntersectionDto = {
  location?: [number, number];
  bearings?: number[];
  entry?: boolean[];
  in?: number;
  out?: number;
  lanes?: OsrmLaneDto[];
};

export type OsrmRouteStepDto = {
  duration: number;
  distance: number;
  name: string;
  maneuver: {
    type: string;
    modifier?: string;
    location: [number, number];
    bearing_before?: number;
    bearing_after?: number;
    exit?: number;
  };
  intersections?: OsrmIntersectionDto[];
};

export type OsrmRouteResponseDto = {
  code: string;
  routes?: Array<{
    duration: number;
    distance: number;
    geometry: { type: "LineString"; coordinates: [number, number][] };
    legs: Array<{ steps: OsrmRouteStepDto[] }>;
  }>;
};
