import { describe, expect, it } from "vitest";
import { ApiRateLimitError } from "@/infrastructure/http/api-rate-limiter";
import { createRateLimitResponse } from "./with-api-rate-limit";

describe("rate limit HTTP response", () => {
  it("returns 429 with Retry-After", async () => {
    const response = createRateLimitResponse(new ApiRateLimitError(7, "rate"));
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("7");
    await expect(response.json()).resolves.toEqual({
      error: "Слишком много запросов. Повторите попытку позже.",
    });
  });
});
