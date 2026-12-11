const DEFAULT_TIMEOUT_MS = 10_000;
const TRUSTED_PROXY_HEADERS = ["none", "x-real-ip", "cf-connecting-ip"] as const;

function trustedProxyHeader(value: string | undefined): typeof TRUSTED_PROXY_HEADERS[number] {
  return TRUSTED_PROXY_HEADERS.find((header) => header === value) ?? "none";
}

export const serverEnv = {
  nominatimBaseUrl: process.env.NOMINATIM_BASE_URL ?? "https://nominatim.openstreetmap.org",
  arcgisGeocodingBaseUrl:
    process.env.ARCGIS_GEOCODING_BASE_URL
    ?? "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer",
  geocodingProvider: process.env.GEOCODING_PROVIDER ?? "auto",
  osrmBaseUrl: process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org",
  countryCodes: process.env.GEOCODING_COUNTRY_CODES
    ?.split(",")
    .map((code) => code.trim().toLowerCase())
    .filter(Boolean),
  userAgent: process.env.APP_USER_AGENT ?? "RouteCraft/1.0 (local-development)",
  externalApiTimeoutMs: Number(process.env.EXTERNAL_API_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  maxDeepSearchTimeMs: Number(process.env.MAX_DEEP_SEARCH_TIME_MS) || 30_000,
  trustedProxyHeader: trustedProxyHeader(process.env.TRUSTED_PROXY_HEADER),
  osrmMaxConcurrency: Number(process.env.OSRM_MAX_CONCURRENCY) || 6,
  osrmMaxQueue: Number(process.env.OSRM_MAX_QUEUE) || 20,
  osrmQueueTimeoutMs: Number(process.env.OSRM_QUEUE_TIMEOUT_MS) || 2_000,
};
