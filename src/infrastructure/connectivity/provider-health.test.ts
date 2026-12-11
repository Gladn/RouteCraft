import { describe, expect, it, vi } from "vitest";
import { classifyProviderStatus, probeProvider, providerAvailable } from "./provider-health";

describe("provider health probes", () => {
  it.each([
    [200, "available"], [204, "available"], [302, "redirected"],
    [401, "misconfigured"], [403, "forbidden"], [429, "rate-limited"], [503, "unavailable"],
  ] as const)("classifies HTTP %i as %s", (status, expected) => {
    expect(classifyProviderStatus(status)).toBe(expected);
  });

  it("never treats 403 or 429 as healthy", () => {
    expect(providerAvailable(classifyProviderStatus(403))).toBe(false);
    expect(providerAvailable(classifyProviderStatus(429))).toBe(false);
  });

  it("uses a bounded functional GET probe", async () => {
    const fetcher = vi.fn(async () => new Response("ok", { status: 200 }));
    expect(await probeProvider({ url: "https://provider.test/status", fetcher })).toBe("available");
    expect(fetcher).toHaveBeenCalledWith("https://provider.test/status", expect.objectContaining({ method: "GET", redirect: "manual" }));
  });
});
