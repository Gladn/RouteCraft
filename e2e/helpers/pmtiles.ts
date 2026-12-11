import type { Route } from "@playwright/test";

export async function fulfillPmTilesRange(route: Route, fixture: Buffer): Promise<void> {
  const range = route.request().headers().range;
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  if (!match) {
    await route.fulfill({
      status: 200,
      contentType: "application/vnd.pmtiles",
      headers: { "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*", "Content-Length": String(fixture.byteLength) },
      body: fixture,
    });
    return;
  }
  const start = Number(match[1]);
  if (start >= fixture.byteLength) {
    await route.fulfill({ status: 416, headers: { "Content-Range": `bytes */${fixture.byteLength}` } });
    return;
  }
  const requestedEnd = match[2] ? Number(match[2]) : fixture.byteLength - 1;
  const end = Math.min(requestedEnd, fixture.byteLength - 1);
  const body = fixture.subarray(start, end + 1);
  await route.fulfill({
    status: 206,
    contentType: "application/vnd.pmtiles",
    headers: {
      "Accept-Ranges": "bytes",
      "Access-Control-Allow-Origin": "*",
      "Content-Length": String(body.byteLength),
      "Content-Range": `bytes ${start}-${end}/${fixture.byteLength}`,
    },
    body,
  });
}
