import type { GeoPoint, RouteMode } from "@/domain/route/route.types";

export type SharedRouteDto = {
  id: string;
  createdAt: string;
  expiresAt?: string;
  routeMode: RouteMode;
  stops: Array<{
    sequence: number;
    label?: string;
    address: string;
    coordinates: GeoPoint;
  }>;
  durationSeconds?: number;
  distanceMeters?: number;
};

export type CreateSharedRouteDto = Omit<SharedRouteDto, "id" | "createdAt" | "expiresAt">;
