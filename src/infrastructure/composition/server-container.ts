import type { GeocodingPort } from "@/application/ports/geocoding.port";
import { GetRouteGeometryUseCase } from "@/application/use-cases/get-route-geometry.use-case";
import { GetRouteMatrixUseCase } from "@/application/use-cases/get-route-matrix.use-case";
import { OptimizeRouteUseCase } from "@/application/use-cases/optimize-route.use-case";
import { ReverseGeocodeUseCase } from "@/application/use-cases/reverse-geocode.use-case";
import { SearchAddressesUseCase } from "@/application/use-cases/search-addresses.use-case";
import { serverEnv } from "@/infrastructure/config/server-env";
import { ArcGisGeocodingAdapter } from "@/infrastructure/geocoding/arcgis-geocoding.adapter";
import { CachedRateLimitedGeocodingAdapter } from "@/infrastructure/geocoding/cached-rate-limited-geocoding.adapter";
import { FallbackGeocodingAdapter } from "@/infrastructure/geocoding/fallback-geocoding.adapter";
import { NominatimGeocodingAdapter } from "@/infrastructure/geocoding/nominatim-geocoding.adapter";
import { OsrmClient } from "@/infrastructure/routing/osrm-client";
import { CachedRouteMatrixAdapter } from "@/infrastructure/routing/cached-route-matrix.adapter";
import { OsrmRouteGeometryAdapter } from "@/infrastructure/routing/osrm-route-geometry.adapter";
import { OsrmRouteMatrixAdapter } from "@/infrastructure/routing/osrm-route-matrix.adapter";

const commonProviderConfig = {
  userAgent: serverEnv.userAgent,
  timeoutMs: serverEnv.externalApiTimeoutMs,
};

const arcgis = new ArcGisGeocodingAdapter({
  ...commonProviderConfig,
  baseUrl: serverEnv.arcgisGeocodingBaseUrl,
});
const nominatim = new NominatimGeocodingAdapter({
  ...commonProviderConfig,
  baseUrl: serverEnv.nominatimBaseUrl,
});

const selectedGeocoding: GeocodingPort = serverEnv.geocodingProvider === "nominatim"
  ? nominatim
  : serverEnv.geocodingProvider === "arcgis"
    ? arcgis
    : new FallbackGeocodingAdapter([arcgis, nominatim]);

const geocoding = new CachedRateLimitedGeocodingAdapter(selectedGeocoding, {
  cacheTtlMs: 10 * 60 * 1000,
  minimumIntervalMs: 1_050,
});

const osrmClient = new OsrmClient({
  baseUrl: serverEnv.osrmBaseUrl,
  userAgent: serverEnv.userAgent,
  timeoutMs: serverEnv.externalApiTimeoutMs,
  maxConcurrency: serverEnv.osrmMaxConcurrency,
  maxQueue: serverEnv.osrmMaxQueue,
  queueTimeoutMs: serverEnv.osrmQueueTimeoutMs,
});
const routeMatrix = new CachedRouteMatrixAdapter(new OsrmRouteMatrixAdapter(osrmClient));
const routeGeometry = new OsrmRouteGeometryAdapter(osrmClient);

export const serverContainer = {
  searchAddresses: new SearchAddressesUseCase(geocoding, serverEnv.countryCodes),
  reverseGeocode: new ReverseGeocodeUseCase(geocoding),
  getRouteMatrix: new GetRouteMatrixUseCase(routeMatrix),
  getRouteGeometry: new GetRouteGeometryUseCase(routeGeometry),
  optimizeRoute: new OptimizeRouteUseCase(routeMatrix, routeGeometry, serverEnv.maxDeepSearchTimeMs),
};
