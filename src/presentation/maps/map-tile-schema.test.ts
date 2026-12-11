import { describe, expect, it } from "vitest";
import {
  PROTOMAPS_V4_VECTOR_LAYERS,
  resolveMapTileSchema,
} from "./map-tile-schema";

describe("map tile schema mapping", () => {
  it("maps the complete real Protomaps v4 schema", () => {
    expect(resolveMapTileSchema(PROTOMAPS_V4_VECTOR_LAYERS)).toEqual({
      boundaries: "boundaries",
      buildings: "buildings",
      earth: "earth",
      landcover: "landcover",
      landuse: "landuse",
      places: "places",
      pointsOfInterest: "pois",
      roads: "roads",
      roadLabels: "roads",
      water: "water",
      waterway: "water",
      parks: "landuse",
      railways: "roads",
      aeroway: "roads",
    });
  });

  it("keeps a usable schema without buildings", () => {
    expect(resolveMapTileSchema(["earth", "water", "roads", "places"]).buildings).toBeUndefined();
  });

  it("keeps a usable schema without POIs", () => {
    expect(resolveMapTileSchema(["earth", "water", "roads", "places"]).pointsOfInterest).toBeUndefined();
  });

  it("accepts OpenMapTiles-style alternative road layer names", () => {
    const schema = resolveMapTileSchema(["transportation", "transportation_name"]);
    expect(schema.roads).toBe("transportation");
    expect(schema.roadLabels).toBe("transportation_name");
  });

  it("does not map an unknown source layer", () => {
    expect(resolveMapTileSchema(["unexpected_layer"])).toEqual({});
  });

  it("supports a minimal land and road schema", () => {
    expect(resolveMapTileSchema(["earth", "roads"])).toMatchObject({
      earth: "earth",
      roads: "roads",
      roadLabels: "roads",
      railways: "roads",
    });
  });
});
