export type ProviderHealthStatus =
  | "available"
  | "redirected"
  | "misconfigured"
  | "forbidden"
  | "rate-limited"
  | "unavailable"
  | "timeout";

export function classifyProviderStatus(status: number): ProviderHealthStatus {
  if (status >= 200 && status < 300) return "available";
  if (status >= 300 && status < 400) return "redirected";
  if (status === 401) return "misconfigured";
  if (status === 403) return "forbidden";
  if (status === 429) return "rate-limited";
  return "unavailable";
}

export async function probeProvider(options: {
  url: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  headers?: HeadersInit;
}): Promise<ProviderHealthStatus> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 2_500);
  try {
    const response = await (options.fetcher ?? fetch)(options.url, {
      method: "GET",
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
      headers: options.headers,
    });
    return classifyProviderStatus(response.status);
  } catch (error) {
    return error instanceof Error && error.name === "AbortError" ? "timeout" : "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}

export function providerAvailable(status: ProviderHealthStatus): boolean {
  return status === "available";
}
