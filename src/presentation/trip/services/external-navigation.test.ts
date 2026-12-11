import { describe, expect, it } from "vitest";
import { getExternalNavigatorLinks } from "./external-navigation";

describe("external navigator links", () => {
  it("создает маршрут в Яндекс Картах до координат остановки", () => {
    const link = getExternalNavigatorLinks({ lat: 43.238, lon: 76.945 })[0];
    const url = new URL(link.href);
    expect(url.hostname).toBe("yandex.ru");
    expect(url.searchParams.get("rtext")).toBe("~43.238,76.945");
  });

  it("создает universal directions URL Google Maps без API key", () => {
    const link = getExternalNavigatorLinks({ lat: 55.75, lon: 37.62 })[1];
    const url = new URL(link.href);
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("destination")).toBe("55.75,37.62");
    expect(url.searchParams.get("dir_action")).toBe("navigate");
  });
});

