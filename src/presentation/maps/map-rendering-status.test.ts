import { describe, expect, it } from "vitest";
import type { ResolvedMapArchive } from "@/presentation/offline-maps/offline-maps-provider";
import { resolveMapRenderingStatus } from "./map-rendering-status";

const archive = (mode: ResolvedMapArchive["mode"], availability: ResolvedMapArchive["availability"]): ResolvedMapArchive => ({
  mode,
  availability,
  source: null,
  region: null,
  identity: { mode },
});

describe("map rendering status", () => {
  it("represents local, remote and no-coverage states", () => {
    expect(resolveMapRenderingStatus(null, false)).toBe("initializing");
    expect(resolveMapRenderingStatus(archive("local", "local-ready"), false)).toBe("local-loading");
    expect(resolveMapRenderingStatus(archive("local", "local-ready"), true)).toBe("local-ready");
    expect(resolveMapRenderingStatus(archive("remote", "remote-ready"), true)).toBe("remote-ready");
    expect(resolveMapRenderingStatus(archive("none", "no-offline-coverage"), false)).toBe("no-offline-coverage");
  });

  it("lets explicit source and style failures take priority", () => {
    expect(resolveMapRenderingStatus(archive("remote", "remote-ready"), true, "source-unavailable")).toBe("source-unavailable");
    expect(resolveMapRenderingStatus(archive("local", "local-ready"), true, "style-error")).toBe("style-error");
  });
});
