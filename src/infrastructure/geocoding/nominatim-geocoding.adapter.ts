import { ExternalServiceError } from "@/application/errors/external-service.error";
import type { AddressSearchOptions, AddressSuggestion } from "@/application/models/geocoding.models";
import type { GeocodingPort } from "@/application/ports/geocoding.port";
import { fetchWithTimeout } from "@/infrastructure/http/fetch-with-timeout";

type NominatimItem = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
};

type NominatimAdapterConfig = {
  baseUrl: string;
  userAgent: string;
  timeoutMs: number;
};

export class NominatimGeocodingAdapter implements GeocodingPort {
  private readonly baseUrl: string;

  constructor(private readonly config: NominatimAdapterConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
  }

  private async request(url: URL): Promise<Response> {
    try {
      const response = await fetchWithTimeout(url, {
        headers: { "User-Agent": this.config.userAgent, "Accept-Language": "ru" },
        cache: "no-store",
      }, this.config.timeoutMs);
      if (!response.ok) throw new ExternalServiceError("Nominatim request failed");
      return response;
    } catch (error) {
      if (error instanceof ExternalServiceError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new ExternalServiceError("Nominatim timeout", "TIMEOUT");
      }
      throw new ExternalServiceError("Nominatim unavailable");
    }
  }

  async search(
    query: string,
    options: AddressSearchOptions = {},
  ): Promise<AddressSuggestion[]> {
    const url = new URL(`${this.baseUrl}/search`);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "0");
    url.searchParams.set("limit", String(Math.min(options.limit ?? 5, 5)));
    if (options.countryCodes?.length) url.searchParams.set("countrycodes", options.countryCodes.join(","));
    const items = (await (await this.request(url)).json()) as NominatimItem[];
    return items.flatMap((item) => {
      const lat = Number(item.lat);
      const lon = Number(item.lon);
      return Number.isFinite(lat) && Number.isFinite(lon)
        ? [{ id: String(item.place_id), displayName: item.display_name, lat, lon, type: item.type ?? null }]
        : [];
    });
  }

  async reverse(lat: number, lon: number): Promise<AddressSuggestion | null> {
    const url = new URL(`${this.baseUrl}/reverse`);
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lon));
    url.searchParams.set("format", "jsonv2");
    const item = (await (await this.request(url)).json()) as NominatimItem;
    if (!item?.display_name) return null;
    return {
      id: String(item.place_id ?? `${lat},${lon}`),
      displayName: item.display_name,
      lat: Number(item.lat ?? lat),
      lon: Number(item.lon ?? lon),
      type: item.type ?? null,
    };
  }
}
