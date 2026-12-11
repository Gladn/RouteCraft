import type { ActiveTrip } from "@/domain/trip/types";

export interface TripRepository {
  getActiveTrip(): Promise<ActiveTrip | null>;
  saveTrip(trip: ActiveTrip): Promise<void>;
  deleteActiveTrip(): Promise<void>;
}

