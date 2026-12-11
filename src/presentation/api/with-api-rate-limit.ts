import { NextResponse } from "next/server";
import {
  apiRateLimiter,
  ApiRateLimitError,
  type ApiRateLimitCategory,
  rateLimitClientKey,
} from "@/infrastructure/http/api-rate-limiter";
import { serverEnv } from "@/infrastructure/config/server-env";

export function createRateLimitResponse(error: ApiRateLimitError): Response {
  return NextResponse.json(
    { error: "Слишком много запросов. Повторите попытку позже." },
    {
      status: 429,
      headers: { "Retry-After": String(error.retryAfterSeconds) },
    },
  );
}

export async function withApiRateLimit(
  request: Request,
  category: ApiRateLimitCategory,
  operation: () => Promise<Response>,
): Promise<Response> {
  try {
    return await apiRateLimiter.run(
      category,
      rateLimitClientKey(request, serverEnv.trustedProxyHeader),
      operation,
    );
  } catch (error) {
    if (!(error instanceof ApiRateLimitError)) throw error;
    console.warn({
      event: "api_rate_limit_exceeded",
      category,
      path: new URL(request.url).pathname,
      reason: error.reason,
      retryAfterSeconds: error.retryAfterSeconds,
    });
    return createRateLimitResponse(error);
  }
}
