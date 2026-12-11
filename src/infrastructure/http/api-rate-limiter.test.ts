import { describe, expect, it } from "vitest";
import {
  API_RATE_LIMIT_POLICIES,
  apiRateLimitCategoryForPath,
  ApiRateLimitError,
  type ApiRateLimitPolicy,
  InMemoryApiRateLimiter,
  rateLimitClientKey,
} from "./api-rate-limiter";

const policy = (capacity: number): ApiRateLimitPolicy => ({
  capacity,
  refillWindowMs: 1_000,
  maxConcurrent: 1,
  maxQueue: 1,
  queueTimeoutMs: 50,
});

function policies(geocode = 2, optimize = 1) {
  return {
    geocode: policy(geocode),
    optimize: policy(optimize),
    routing: policy(2),
    share: policy(1),
    "offline-map-create": policy(1),
    "offline-map-status": policy(10),
    "offline-map-delete": policy(2),
  };
}

describe("application API rate limiter", () => {
  it("uses separate production budgets for offline-map lifecycle operations", () => {
    expect(API_RATE_LIMIT_POLICIES["offline-map-create"]).toEqual({ capacity: 4, refillWindowMs: 60_000, maxConcurrent: 1, maxQueue: 2, queueTimeoutMs: 1_000 });
    expect(API_RATE_LIMIT_POLICIES["offline-map-status"]).toEqual({ capacity: 60, refillWindowMs: 60_000, maxConcurrent: 8, maxQueue: 32, queueTimeoutMs: 1_000 });
    expect(API_RATE_LIMIT_POLICIES["offline-map-delete"]).toEqual({ capacity: 10, refillWindowMs: 60_000, maxConcurrent: 2, maxQueue: 4, queueTimeoutMs: 1_000 });
  });

  it("allows a request and rejects a burst above the category capacity", async () => {
    const limiter = new InMemoryApiRateLimiter(policies());
    await expect(limiter.run("geocode", "ip:1", async () => "ok")).resolves.toBe("ok");
    await expect(limiter.run("geocode", "ip:1", async () => "ok")).resolves.toBe("ok");
    await expect(limiter.run("geocode", "ip:1", async () => "no"))
      .rejects.toMatchObject({ reason: "rate", retryAfterSeconds: 1 });
  });

  it("recovers as the refill window advances", async () => {
    let now = 0;
    const limiter = new InMemoryApiRateLimiter(policies(1), () => now);
    await limiter.run("geocode", "ip:1", async () => undefined);
    await expect(limiter.run("geocode", "ip:1", async () => undefined)).rejects.toBeInstanceOf(ApiRateLimitError);
    now = 1_000;
    await expect(limiter.run("geocode", "ip:1", async () => "restored")).resolves.toBe("restored");
  });

  it("keeps endpoint categories and client keys independent", async () => {
    const limiter = new InMemoryApiRateLimiter(policies(2, 1));
    await limiter.run("optimize", "ip:1", async () => undefined);
    await expect(limiter.run("optimize", "ip:1", async () => undefined)).rejects.toBeInstanceOf(ApiRateLimitError);
    await expect(limiter.run("geocode", "ip:1", async () => "other-category")).resolves.toBe("other-category");
    await expect(limiter.run("optimize", "ip:2", async () => "other-client")).resolves.toBe("other-client");
  });

  it("does not classify static PMTiles as a limited public API", () => {
    expect(apiRateLimitCategoryForPath("/maps/kz-almaty.pmtiles", "GET")).toBeNull();
    expect(apiRateLimitCategoryForPath("/api/route-matrix", "POST")).toBe("routing");
    expect(apiRateLimitCategoryForPath("/api/offline-map-packages", "POST")).toBe("offline-map-create");
    expect(apiRateLimitCategoryForPath("/api/offline-map-packages/map-abc", "GET")).toBe("offline-map-status");
    expect(apiRateLimitCategoryForPath("/api/offline-map-packages/map-abc", "DELETE")).toBe("offline-map-delete");
  });

  it("does not spend create tokens while polling job status", async () => {
    const limiter = new InMemoryApiRateLimiter(policies());
    await limiter.run("offline-map-create", "ip:1", async () => undefined);
    await expect(limiter.run("offline-map-create", "ip:1", async () => undefined)).rejects.toBeInstanceOf(ApiRateLimitError);
    for (let index = 0; index < 10; index += 1) {
      await expect(limiter.run("offline-map-status", "ip:1", async () => index)).resolves.toBe(index);
    }
    await expect(limiter.run("offline-map-delete", "ip:1", async () => "cancelled")).resolves.toBe("cancelled");
  });

  it("trusts only the explicitly configured single-value proxy header", () => {
    const request = new Request("https://routecraft.test/api/geocode", {
      headers: { "x-forwarded-for": "203.0.113.9", "x-real-ip": "198.51.100.4" },
    });
    expect(rateLimitClientKey(request, "none")).toBe("direct-client");
    expect(rateLimitClientKey(request, "x-real-ip")).toBe("ip:198.51.100.4");
  });
});
