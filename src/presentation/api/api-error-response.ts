import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ExternalServiceError } from "@/application/errors/external-service.error";
import { InvalidRouteConfigurationError } from "@/application/errors/invalid-route-configuration.error";
import { RouteUnavailableError } from "@/domain/route/route.errors";
import { createClientId } from "@/shared/ids/client-id";

function errorResponse(
  message: string,
  code: string,
  status: number,
  retryable: boolean,
  requestId: string,
): NextResponse {
  return NextResponse.json({ error: message, code, retryable, requestId }, { status });
}

export function createApiErrorResponse(error: unknown, context: string): NextResponse {
  const requestId = createClientId("error");
  const serviceName = context.includes("geocode")
    ? "Сервис поиска адресов"
    : "Сервис построения маршрутов";

  if (error instanceof ZodError || error instanceof InvalidRouteConfigurationError) {
    console.warn({ event: "invalid_route_configuration", context, requestId });
    return errorResponse(
      "Проверьте выбранные точки и параметры маршрута.",
      "INVALID_INPUT",
      400,
      false,
      requestId,
    );
  }
  if (error instanceof RouteUnavailableError || (error instanceof ExternalServiceError && error.code === "NO_ROUTE")) {
    return errorResponse(
      "Не удалось проложить автомобильный маршрут между некоторыми точками. Проверьте, что они находятся рядом с доступными дорогами.",
      "ROUTE_UNAVAILABLE",
      422,
      false,
      requestId,
    );
  }
  if (error instanceof ExternalServiceError && error.code === "TIMEOUT") {
    return errorResponse(
      `${serviceName} не успел ответить. Введенные адреса сохранены — повторите попытку через минуту.`,
      "UPSTREAM_TIMEOUT",
      504,
      true,
      requestId,
    );
  }
  if (error instanceof ExternalServiceError) {
    console.warn({
      event: "upstream_error",
      context,
      requestId,
      code: error.code,
      message: error.message,
    });
    return errorResponse(
      `${serviceName} временно недоступен. Введенные адреса сохранены — попробуйте еще раз немного позже.`,
      "UPSTREAM_UNAVAILABLE",
      503,
      true,
      requestId,
    );
  }
  console.error({
    event: "api_error",
    context,
    requestId,
    error: error instanceof Error ? error.message : "unknown",
  });
  return errorResponse(
    "На сервере произошла непредвиденная ошибка. Введенные адреса сохранены — обновите страницу и повторите расчет.",
    "INTERNAL_ERROR",
    500,
    true,
    requestId,
  );
}
