export interface MapTileSchema {
  earth?: string;
  water?: string;
  waterway?: string;
  landuse?: string;
  landcover?: string;
  parks?: string;
  buildings?: string;
  roads?: string;
  roadLabels?: string;
  places?: string;
  pointsOfInterest?: string;
  boundaries?: string;
  railways?: string;
  aeroway?: string;
}

export const PROTOMAPS_V4_VECTOR_LAYERS = [
  "boundaries",
  "buildings",
  "earth",
  "landcover",
  "landuse",
  "places",
  "pois",
  "roads",
  "water",
] as const;

const aliases = {
  earth: ["earth", "land"],
  water: ["water"],
  waterway: ["waterway", "waterways"],
  landuse: ["landuse"],
  landcover: ["landcover"],
  parks: ["park", "parks"],
  buildings: ["buildings", "building"],
  roads: ["roads", "transportation"],
  roadLabels: ["transportation_name", "road_name", "road_labels"],
  places: ["places", "place"],
  pointsOfInterest: ["pois", "poi"],
  boundaries: ["boundaries", "boundary"],
  railways: ["railway", "railways"],
  aeroway: ["aeroway", "aeroways"],
} as const satisfies Record<keyof MapTileSchema, readonly string[]>;

export function resolveMapTileSchema(vectorLayerIds: readonly string[]): MapTileSchema {
  const available = new Set(vectorLayerIds);
  const pick = (names: readonly string[]) => names.find((name) => available.has(name));
  const schema: MapTileSchema = {};
  for (const [key, names] of Object.entries(aliases) as Array<[keyof MapTileSchema, readonly string[]]>) {
    const layer = pick(names);
    if (layer) schema[key] = layer;
  }

  schema.waterway ??= schema.water;
  schema.parks ??= schema.landuse;
  schema.roadLabels ??= schema.roads;
  schema.railways ??= schema.roads;
  schema.aeroway ??= schema.roads;
  return schema;
}

export function availableSchemaLayers(schema: MapTileSchema): Set<string> {
  return new Set(Object.values(schema).filter((value): value is string => Boolean(value)));
}

export function missingCoreMapLayers(schema: MapTileSchema): string[] {
  return (["earth", "water", "roads", "places"] as const)
    .filter((key) => !schema[key]);
}
