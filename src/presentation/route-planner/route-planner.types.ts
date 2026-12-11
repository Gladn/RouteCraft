import type { GeoPoint } from "@/domain/route/route.types";
import type {
  StopMetadata,
  StopOrderConstraint,
  StopPriority,
  TimeWindow,
} from "@/domain/route/stop.types";

export type RouteFormPoint = {
  id: string;
  inputValue: string;
  displayName: string;
  originalAddress?: string;
  coordinates: GeoPoint | null;
  metadata?: StopMetadata;
  priority?: StopPriority;
  orderConstraint?: StopOrderConstraint;
  fixedPosition?: number;
  timeWindow?: TimeWindow;
  serviceDurationMinutes?: number;
};
