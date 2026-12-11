import { z } from "zod";

const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

export const createSharedRouteSchema = z.object({
  routeMode: z.enum(["free-finish", "fixed-finish", "round-trip"]),
  stops: z.array(z.object({
    sequence: z.number().int().nonnegative(),
    label: z.string().trim().max(160).optional(),
    address: z.string().trim().min(1).max(300),
    coordinates: geoPointSchema,
  })).min(3).max(101),
  durationSeconds: z.number().finite().nonnegative().optional(),
  distanceMeters: z.number().finite().nonnegative().optional(),
});

export const sharedRouteIdSchema = z.string().regex(/^[A-Za-z0-9_-]{20,32}$/);
