import { isIP } from "node:net";
import { BoundedConcurrencyGate, BoundedQueueError } from "./bounded-concurrency";

export type ApiRateLimitCategory =
  | "geocode"
  | "optimize"
  | "routing"
  | "share"
  | "offline-map-create"
  | "offline-map-status"
  | "offline-map-delete";
export type TrustedProxyHeader = "none" | "x-real-ip" | "cf-connecting-ip";

export type ApiRateLimitPolicy = {
  capacity: number;
  refillWindowMs: number;
  maxConcurrent: number;
  maxQueue: number;
  queueTimeoutMs: number;
};

export const API_RATE_LIMIT_POLICIES: Record<ApiRateLimitCategory, ApiRateLimitPolicy> = {
  geocode: { capacity: 30, refillWindowMs: 60_000, maxConcurrent: 4, maxQueue: 12, queueTimeoutMs: 2_000 },
  optimize: { capacity: 12, refillWindowMs: 60_000, maxConcurrent: 2, maxQueue: 4, queueTimeoutMs: 2_000 },
  routing: { capacity: 24, refillWindowMs: 60_000, maxConcurrent: 4, maxQueue: 8, queueTimeoutMs: 2_000 },
  share: { capacity: 8, refillWindowMs: 60_000, maxConcurrent: 2, maxQueue: 4, queueTimeoutMs: 1_000 },
  "offline-map-create": { capacity: 4, refillWindowMs: 60_000, maxConcurrent: 1, maxQueue: 2, queueTimeoutMs: 1_000 },
  "offline-map-status": { capacity: 60, refillWindowMs: 60_000, maxConcurrent: 8, maxQueue: 32, queueTimeoutMs: 1_000 },
  "offline-map-delete": { capacity: 10, refillWindowMs: 60_000, maxConcurrent: 2, maxQueue: 4, queueTimeoutMs: 1_000 },
};

export class ApiRateLimitError extends Error {
  constructor(
    readonly retryAfterSeconds: number,
    readonly reason: "rate" | "queue-full" | "queue-timeout",
  ) {
    super("API rate limit exceeded");
    this.name = "ApiRateLimitError";
  }
}

type Bucket = { tokens: number; updatedAt: number };

export class InMemoryApiRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly gates: Record<ApiRateLimitCategory, BoundedConcurrencyGate>;

  constructor(
    private readonly policies: Record<ApiRateLimitCategory, ApiRateLimitPolicy> = API_RATE_LIMIT_POLICIES,
    private readonly now: () => number = Date.now,
  ) {
    this.gates = Object.fromEntries(
      Object.entries(policies).map(([category, policy]) => [
        category,
        new BoundedConcurrencyGate(policy.maxConcurrent, policy.maxQueue, policy.queueTimeoutMs),
      ]),
    ) as Record<ApiRateLimitCategory, BoundedConcurrencyGate>;
  }

  async run<T>(category: ApiRateLimitCategory, clientKey: string, operation: () => Promise<T>): Promise<T> {
    this.consume(category, clientKey);
    try {
      return await this.gates[category].run(operation);
    } catch (error) {
      if (error instanceof BoundedQueueError) {
        throw new ApiRateLimitError(
          Math.max(1, Math.ceil(this.policies[category].queueTimeoutMs / 1_000)),
          error.reason,
        );
      }
      throw error;
    }
  }

  private consume(category: ApiRateLimitCategory, clientKey: string): void {
    const policy = this.policies[category];
    const key = `${category}:${clientKey}`;
    const now = this.now();
    const current = this.buckets.get(key) ?? { tokens: policy.capacity, updatedAt: now };
    const refillPerMs = policy.capacity / policy.refillWindowMs;
    const elapsed = Math.max(0, now - current.updatedAt);
    const tokens = Math.min(policy.capacity, current.tokens + elapsed * refillPerMs);
    if (tokens < 1) {
      current.tokens = tokens;
      current.updatedAt = now;
      this.buckets.set(key, current);
      throw new ApiRateLimitError(Math.max(1, Math.ceil((1 - tokens) / refillPerMs / 1_000)), "rate");
    }
    this.buckets.set(key, { tokens: tokens - 1, updatedAt: now });
    if (this.buckets.size > 10_000) this.prune(now);
  }

  private prune(now: number): void {
    const maximumWindow = Math.max(...Object.values(this.policies).map((policy) => policy.refillWindowMs));
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.updatedAt > maximumWindow * 2) this.buckets.delete(key);
    }
  }
}

export function apiRateLimitCategoryForPath(pathname: string, method: string): ApiRateLimitCategory | null {
  if ((pathname === "/api/geocode" || pathname === "/api/reverse-geocode") && method === "GET") return "geocode";
  if (pathname === "/api/optimize" && method === "POST") return "optimize";
  if ((pathname === "/api/route-matrix" || pathname === "/api/route-geometry") && method === "POST") return "routing";
  if (pathname === "/api/shared-routes" && method === "POST") return "share";
  if (pathname === "/api/offline-map-packages" && method === "POST") return "offline-map-create";
  if (/^\/api\/offline-map-packages\/[^/]+$/.test(pathname) && method === "GET") return "offline-map-status";
  if (/^\/api\/offline-map-packages\/[^/]+$/.test(pathname) && method === "DELETE") return "offline-map-delete";
  return null;
}

export function rateLimitClientKey(request: Request, trustedHeader: TrustedProxyHeader): string {
  if (trustedHeader === "none") return "direct-client";
  const candidate = request.headers.get(trustedHeader)?.trim();
  return candidate && isIP(candidate) ? `ip:${candidate}` : "unidentified-proxy-client";
}

const globalRateLimiter = globalThis as typeof globalThis & {
  __routecraftApiRateLimiter?: InMemoryApiRateLimiter;
};

export const apiRateLimiter = globalRateLimiter.__routecraftApiRateLimiter
  ?? new InMemoryApiRateLimiter();
globalRateLimiter.__routecraftApiRateLimiter = apiRateLimiter;
