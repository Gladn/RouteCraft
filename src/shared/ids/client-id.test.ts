import { describe, expect, it } from "vitest";
import { createClientId } from "./client-id";

describe("createClientId", () => {
  it("создает ID без Web Crypto для HTTP и старых Android-браузеров", () => {
    const first = createClientId("stop", null);
    const second = createClientId("stop", null);

    expect(first).toMatch(/^stop-/);
    expect(second).toMatch(/^stop-/);
    expect(first).not.toBe(second);
  });

  it("использует randomUUID, когда безопасный API доступен", () => {
    const id = createClientId("stop", {
      randomUUID: () => "test-uuid",
    } as Crypto);

    expect(id).toBe("test-uuid");
  });
});
