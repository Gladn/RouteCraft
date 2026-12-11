import { describe, expect, it } from "vitest";
import {
  RoutePlannerApiError,
  toRoutePlannerErrorMessage,
} from "./route-planner-api";

describe("route planner API errors", () => {
  it("показывает пользователю сообщение API и код для диагностики", () => {
    const error = new RoutePlannerApiError(
      "Сервис маршрутов временно недоступен.",
      "UPSTREAM_UNAVAILABLE",
      503,
      true,
      "error-123",
    );

    expect(toRoutePlannerErrorMessage(error)).toBe(
      "Сервис маршрутов временно недоступен. Код ошибки: error-123.",
    );
  });

  it("не показывает технический текст неизвестной ошибки", () => {
    const message = toRoutePlannerErrorMessage(new TypeError("Failed to fetch"));

    expect(message).toContain("Не удалось связаться с сервером RouteCraft");
    expect(message).not.toContain("Failed to fetch");
  });
});
