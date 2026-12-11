import { z } from "zod";
import type { OfflineMapManifest } from "@/domain/offline-map/types";

const boundsSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]).refine(([west, south, east, north]) => west < east && south < north, "Некорректные границы региона");

const manifestSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string().datetime().optional(),
  regions: z.array(z.object({
    id: z.string().min(1),
    country: z.string().length(2),
    name: z.string().min(1),
    version: z.string().min(1),
    url: z.string().min(1),
    fileName: z.string().regex(/\.pmtiles$/),
    sizeBytes: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
    bounds: boundsSchema,
    minZoom: z.number().int().min(0).max(24),
    maxZoom: z.number().int().min(0).max(24),
    available: z.boolean().default(true),
  }).refine((region) => region.minZoom <= region.maxZoom, "Некорректный диапазон масштабов")),
});

export function parseOfflineMapManifest(value: unknown): OfflineMapManifest {
  return manifestSchema.parse(value) as OfflineMapManifest;
}

export async function loadOfflineMapManifest(signal?: AbortSignal): Promise<OfflineMapManifest> {
  const response = await fetch("/maps/manifest.json", { cache: "no-cache", signal });
  if (!response.ok) throw new Error("Не удалось загрузить список офлайн-карт.");
  return parseOfflineMapManifest(await response.json());
}
