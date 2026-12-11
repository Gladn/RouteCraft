import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

describe("POST /api/optimize", () => {
  it("returns a public 400 INVALID_INPUT for FAST schedules over 30 addresses", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await POST(new Request("http://localhost/api/optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routeMode: "free-finish",
        optimizationMode: "fast",
        start: { lat: 43.2, lon: 76.9 },
        destinations: Array.from({ length: 31 }, (_, index) => ({
          lat: 43.2 + index * 0.001,
          lon: 76.9 + index * 0.001,
        })),
        plannedStartAt: "2026-07-16T09:00:00.000+05:00",
      }),
    }));
    const body = await response.json() as { code?: string };

    expect(response.status).toBe(400);
    expect(body.code).toBe("INVALID_INPUT");
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: "invalid_route_configuration" }));
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });
});
