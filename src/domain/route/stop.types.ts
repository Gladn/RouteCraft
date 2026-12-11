export type StopMetadata = {
  name?: string;
  phone?: string;
  comment?: string;
};

export type StopPriority = "normal" | "high";

export type StopOrderConstraint = "none" | "first" | "last" | "fixed-position";

export type TimeWindow = {
  start: string;
  end: string;
};

export type RouteStopOptions = {
  id: string;
  pointIndex: number;
  metadata?: StopMetadata;
  priority?: StopPriority;
  orderConstraint?: StopOrderConstraint;
  fixedPosition?: number;
  timeWindow?: TimeWindow;
  serviceDurationMinutes?: number;
};

export type PrecedenceConstraint = {
  beforeStopId: string;
  afterStopId: string;
};

export type RoutePlanningConstraints = {
  stops: RouteStopOptions[];
  precedence: PrecedenceConstraint[];
};
