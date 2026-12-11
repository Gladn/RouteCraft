import { afterEach, describe, expect, it, vi } from "vitest";
import { probeConnection } from "./connection-provider";

describe("probeConnection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns offline immediately when the browser reports no network", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(await probeConnection()).toBe("offline");
  });

  it("returns degraded when RouteCraft is reachable but a dependency is not", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "degraded", dependencies: { routing: false } }), { status: 200 })));
    expect(await probeConnection()).toBe("degraded");
  });

  it("returns online only after a successful deep health probe", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", dependencies: { routing: true, geocoding: true } }), { status: 200 })));
    expect(await probeConnection()).toBe("online");
  });
});
