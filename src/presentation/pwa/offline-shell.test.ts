import { describe, expect, it } from "vitest";
import { offlineShellPreparationFromReply, serviceWorkerUrl } from "./offline-shell";

describe("PWA cache version", () => {
  it("places the generated build id in the service worker URL", () => {
    expect(serviceWorkerUrl("build/2026 07")).toBe("/sw.js?v=build%2F2026%2007");
  });

  it("does not report readiness when a critical worker check failed", () => {
    expect(offlineShellPreparationFromReply({ ok: false, chunksReady: true, assetsReady: false }))
      .toEqual({ status: "failed", chunksReady: true, assetsReady: false, buildId: undefined });
  });
});
