const DEFAULT_UPSTREAM_URL = "https://data.source.coop/protomaps/openstreetmap/v4.pmtiles";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;

const FORWARDED_REQUEST_HEADERS = [
  "range",
  "if-range",
  "if-none-match",
  "if-modified-since",
] as const;

const FORWARDED_RESPONSE_HEADERS = [
  "accept-ranges",
  "age",
  "cache-control",
  "content-encoding",
  "content-length",
  "content-range",
  "content-type",
  "etag",
  "expires",
  "last-modified",
  "vary",
] as const;

export type PmTilesProxyMethod = "GET" | "HEAD";

export type RemotePmTilesProxyOptions = {
  upstreamUrl?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
};

function configuredTimeoutMs(value = process.env.BASEMAP_PROXY_TIMEOUT_MS): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.round(parsed), MAX_TIMEOUT_MS);
}

function proxyError(method: PmTilesProxyMethod, message: string, status: number, code: string): Response {
  const headers = new Headers({
    "cache-control": "no-store",
    "x-routecraft-map-error": code,
  });
  if (method === "HEAD") return new Response(null, { status, headers });
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ error: message, code }), { status, headers });
}

function copyRequestHeaders(request: Request): Headers {
  const headers = new Headers({
    accept: "application/octet-stream",
    "accept-encoding": "identity",
    "user-agent": process.env.APP_USER_AGENT ?? "RouteCraft/1.0",
  });
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

function copyResponseHeaders(upstream: Response): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("content-type")) headers.set("content-type", "application/octet-stream");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-routecraft-map-proxy", "stream");
  return headers;
}

function isTimeout(error: unknown, timeoutSignal: AbortSignal): boolean {
  return timeoutSignal.aborted
    || (error instanceof DOMException && ["AbortError", "TimeoutError"].includes(error.name));
}

export async function createRemotePmTilesProxyResponse(
  request: Request,
  method: PmTilesProxyMethod,
  options: RemotePmTilesProxyOptions = {},
): Promise<Response> {
  const range = request.headers.get("range");
  if (method === "GET" && !range) {
    return proxyError(method, "Для загрузки карты нужен диапазон байтов.", 400, "range-required");
  }

  const upstreamUrl = options.upstreamUrl
    ?? process.env.BASEMAP_PMTILES_UPSTREAM_URL
    ?? DEFAULT_UPSTREAM_URL;
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? configuredTimeoutMs());
  const signal = AbortSignal.any([request.signal, timeoutSignal]);

  try {
    const upstream = await (options.fetcher ?? fetch)(upstreamUrl, {
      method,
      headers: copyRequestHeaders(request),
      cache: "no-store",
      redirect: "follow",
      signal,
    });

    if (upstream.status >= 500 || [401, 403, 404, 429].includes(upstream.status)) {
      await upstream.body?.cancel();
      const status = upstream.status === 429 ? 503 : 502;
      return proxyError(method, "Онлайн-карта временно недоступна. Повторите позже.", status, "upstream-unavailable");
    }

    if (range && ![206, 416].includes(upstream.status)) {
      await upstream.body?.cancel();
      return proxyError(method, "Источник карты не поддержал загрузку по частям.", 502, "range-not-supported");
    }

    const headers = copyResponseHeaders(upstream);
    const body = method === "HEAD" || [204, 205, 304].includes(upstream.status)
      ? null
      : upstream.body;
    return new Response(body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  } catch (error) {
    if (request.signal.aborted) {
      return proxyError(method, "Загрузка карты отменена.", 499, "request-aborted");
    }
    if (isTimeout(error, timeoutSignal)) {
      return proxyError(method, "Источник карты не ответил вовремя. Повторите позже.", 504, "upstream-timeout");
    }
    return proxyError(method, "Не удалось подключиться к источнику онлайн-карты.", 502, "upstream-unavailable");
  }
}
