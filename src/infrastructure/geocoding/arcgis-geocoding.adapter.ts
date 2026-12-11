import { ExternalServiceError } from "@/application/errors/external-service.error";
import type { AddressSearchOptions, AddressSuggestion } from "@/application/models/geocoding.models";
import type { GeocodingPort } from "@/application/ports/geocoding.port";
import { fetchWithTimeout } from "@/infrastructure/http/fetch-with-timeout";

type ArcGisCandidate = {
  address: string;
  location: { x: number; y: number };
  attributes?: {
    Addr_type?: string;
    Type?: string;
    Country?: string;
  };
};

type ArcGisSearchResponse = {
  candidates?: ArcGisCandidate[];
  error?: { message?: string };
};

type ArcGisReverseResponse = {
  address?: {
    Match_addr?: string;
    LongLabel?: string;
    Addr_type?: string;
  };
  location?: { x: number; y: number };
  error?: { message?: string };
};

const COUNTRY_CODES: Record<string, string> = {
  kz: "KAZ",
  ru: "RUS",
};

type ArcGisAdapterConfig = {
  baseUrl: string;
  userAgent: string;
  timeoutMs: number;
};

export class ArcGisGeocodingAdapter implements GeocodingPort {
  private readonly baseUrl: string;

  constructor(private readonly config: ArcGisAdapterConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
  }

  private async getJson<T>(url: URL): Promise<T> {
    try {
      const response = await fetchWithTimeout(
        url,
        {
          headers: {
            "User-Agent": this.config.userAgent,
            Accept: "application/json",
          },
          cache: "no-store",
        },
        this.config.timeoutMs,
      );
      if (!response.ok) throw new ExternalServiceError(`ArcGIS request failed: ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof ExternalServiceError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new ExternalServiceError("ArcGIS timeout", "TIMEOUT");
      }
      throw new ExternalServiceError("ArcGIS geocoder unavailable");
    }
  }

  async search(
    query: string,
    options: AddressSearchOptions = {},
  ): Promise<AddressSuggestion[]> {
    const limit = Math.min(options.limit ?? 5, 5);
    const url = new URL(`${this.baseUrl}/findAddressCandidates`);
    url.searchParams.set("SingleLine", query);
    url.searchParams.set("f", "json");
    url.searchParams.set("outSR", "4326");
    url.searchParams.set("langCode", "ru");
    url.searchParams.set("forStorage", "false");
    url.searchParams.set("maxLocations", String(Math.max(10, limit)));
    url.searchParams.set("outFields", "Addr_type,Type,Country");

    const data = await this.getJson<ArcGisSearchResponse>(url);
    if (data.error) throw new ExternalServiceError(data.error.message ?? "ArcGIS search failed");
    const allowedCountries = new Set(
      options.countryCodes?.map((code) => COUNTRY_CODES[code.toLowerCase()] ?? code.toUpperCase()),
    );

    return (data.candidates ?? [])
      .filter((candidate) => {
        const { x: lon, y: lat } = candidate.location;
        const country = candidate.attributes?.Country;
        return Number.isFinite(lat)
          && Number.isFinite(lon)
          && (!allowedCountries.size || (country ? allowedCountries.has(country) : true));
      })
      .slice(0, limit)
      .map((candidate, index) => ({
        id: `arcgis-${candidate.location.y}-${candidate.location.x}-${index}`,
        displayName: candidate.address,
        lat: candidate.location.y,
        lon: candidate.location.x,
        type: candidate.attributes?.Addr_type ?? candidate.attributes?.Type ?? null,
      }));
  }

  async reverse(lat: number, lon: number): Promise<AddressSuggestion | null> {
    const url = new URL(`${this.baseUrl}/reverseGeocode`);
    url.searchParams.set("location", `${lon},${lat}`);
    url.searchParams.set("f", "json");
    url.searchParams.set("outSR", "4326");
    url.searchParams.set("langCode", "ru");
    const data = await this.getJson<ArcGisReverseResponse>(url);
    if (data.error || !data.address) return null;
    const point = data.location ?? { x: lon, y: lat };
    const displayName = data.address.LongLabel ?? data.address.Match_addr;
    if (!displayName) return null;
    return {
      id: `arcgis-reverse-${point.y}-${point.x}`,
      displayName,
      lat: point.y,
      lon: point.x,
      type: data.address.Addr_type ?? null,
    };
  }
}
