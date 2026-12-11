import type { GeoPoint } from "@/domain/route/route.types";
import type { AddressSuggestion } from "../models/geocoding.models";
import type { GeocodingPort } from "../ports/geocoding.port";

export class ReverseGeocodeUseCase {
  constructor(private readonly geocoding: GeocodingPort) {}

  execute(point: GeoPoint): Promise<AddressSuggestion | null> {
    return this.geocoding.reverse(point.lat, point.lon);
  }
}
