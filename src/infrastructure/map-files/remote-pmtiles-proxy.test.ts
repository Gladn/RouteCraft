import { describe, expect, it, vi } from "vitest";
import { createRemotePmTilesProxyResponse } from "./remote-pmtiles-proxy";

const requestUrl = "http://routecraft.test/maps/global/v4.pmtiles";
const upstreamUrl = "https://maps.example.test/global.pmtiles";

describe("remote PMTiles range proxy", () => {
  it("forwards GET ranges and returns the upstream body as the same stream", async () => {
    const body = new ReadableStream<Uint8Array>();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return new Response(body, {
        status: 206,
        headers: {
          "accept-ranges": "bytes",
          "content-length": "127",
          "content-range": "bytes 0-126/1000",
          "content-type": "application/octet-stream",
          etag: '"map-v4"',
        },
      });
    });
    const request = new Request(requestUrl, {
      headers: { Range: "bytes=0-126", "If-Range": '"map-v4"' },
    });

    const response = await createRemotePmTilesProxyResponse(request, "GET", {
      upstreamUrl,
      fetcher: fetcher as typeof fetch,
      timeoutMs: 1_000,
    });

    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(upstreamUrl);
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("range")).toBe("bytes=0-126");
    expect(new Headers(init?.headers).get("if-range")).toBe('"map-v4"');
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-126/1000");
    expect(response.headers.get("content-length")).toBe("127");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("x-routecraft-map-proxy")).toBe("stream");
    expect(response.body).toBe(body);
  });

  it("supports HEAD with Range and never attaches a response body", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return new Response(null, {
        status: 206,
        headers: {
          "accept-ranges": "bytes",
          "content-length": "127",
          "content-range": "bytes 0-126/1000",
        },
      });
    });
    const request = new Request(requestUrl, { method: "HEAD", headers: { Range: "bytes=0-126" } });

    const response = await createRemotePmTilesProxyResponse(request, "HEAD", {
      upstreamUrl,
      fetcher: fetcher as typeof fetch,
      timeoutMs: 1_000,
    });

    expect(fetcher.mock.calls[0][1]?.method).toBe("HEAD");
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-126/1000");
    expect(response.body).toBeNull();
  });

  it("refuses a full 125 GB GET when Range is missing", async () => {
    const fetcher = vi.fn();
    const response = await createRemotePmTilesProxyResponse(new Request(requestUrl), "GET", {
      upstreamUrl,
      fetcher: fetcher as typeof fetch,
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("x-routecraft-map-error")).toBe("range-required");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects an upstream that ignores the requested range", async () => {
    const fetcher = vi.fn(async () => new Response("whole archive", {
      status: 200,
      headers: { "content-length": "134812420554" },
    }));
    const request = new Request(requestUrl, { headers: { Range: "bytes=0-126" } });

    const response = await createRemotePmTilesProxyResponse(request, "GET", {
      upstreamUrl,
      fetcher: fetcher as typeof fetch,
    });

    expect(response.status).toBe(502);
    expect(response.headers.get("x-routecraft-map-error")).toBe("range-not-supported");
  });

  it("returns readable 502 and 504 responses for upstream failures", async () => {
    const request = new Request(requestUrl, { headers: { Range: "bytes=0-126" } });
    const unavailable = await createRemotePmTilesProxyResponse(request, "GET", {
      upstreamUrl,
      fetcher: vi.fn(async () => new Response(null, { status: 503 })) as typeof fetch,
    });
    const timeout = await createRemotePmTilesProxyResponse(request, "GET", {
      upstreamUrl,
      fetcher: vi.fn(async () => { throw new DOMException("timeout", "TimeoutError"); }) as typeof fetch,
    });

    expect(unavailable.status).toBe(502);
    await expect(unavailable.json()).resolves.toMatchObject({ code: "upstream-unavailable" });
    expect(timeout.status).toBe(504);
    await expect(timeout.json()).resolves.toMatchObject({ code: "upstream-timeout" });
  });
});
