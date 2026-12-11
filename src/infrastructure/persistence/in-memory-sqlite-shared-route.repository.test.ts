import { describe, expect, it } from "vitest";
import { InMemorySqliteSharedRouteRepository } from "./in-memory-sqlite-shared-route.repository";
import { SqliteSharedRouteRepository } from "./sqlite-shared-route.repository";
import { createSharedRouteSchema } from "@/presentation/sharing/shared-route-schema";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const shared = {
  createdAt: "2026-07-14T04:00:00.000Z",
  routeMode: "free-finish" as const,
  stops: [
    { sequence: 0, address: "Старт", coordinates: { lat: 1, lon: 1 } },
    { sequence: 1, label: "A", address: "A", coordinates: { lat: 2, lon: 2 } },
    { sequence: 2, label: "B", address: "B", coordinates: { lat: 3, lon: 3 } },
  ],
};

describe("in-memory SQLite shared routes", () => {
  it("creates and retrieves a shared route with an unpredictable id", async () => {
    const repository = new InMemorySqliteSharedRouteRepository();
    const { id, expiresAt } = await repository.create(shared);
    expect(id).toMatch(/^[A-Za-z0-9_-]{20,32}$/);
    expect(expiresAt).toBeTruthy();
    expect(await repository.getById(id)).toMatchObject({ id, expiresAt, stops: shared.stops });
  });

  it("returns null for unknown ids and is isolated in memory", async () => {
    const first = new InMemorySqliteSharedRouteRepository();
    const { id } = await first.create(shared);
    expect(await new InMemorySqliteSharedRouteRepository().getById(id)).toBeNull();
  });

  it("strips private phone and comment fields from the public DTO", () => {
    const parsed = createSharedRouteSchema.parse({
      routeMode: shared.routeMode,
      stops: shared.stops.map((stop) => ({ ...stop, phone: "+7000", comment: "private" })),
    });
    expect(parsed.stops[0]).not.toHaveProperty("phone");
    expect(parsed.stops[0]).not.toHaveProperty("comment");
  });

  it("persists shared routes across repository restarts", async () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-shared-"));
    const path = join(directory, "routes.sqlite");
    try {
      const first = new SqliteSharedRouteRepository(path);
      const { id } = await first.create(shared);
      first.close();
      const second = new SqliteSharedRouteRepository(path);
      expect(await second.getById(id)).toMatchObject({ id, stops: shared.stops });
      second.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("expires public links after their TTL", async () => {
    let now = 1_000;
    const repository = new SqliteSharedRouteRepository(":memory:", {
      ttlMs: 500,
      now: () => now,
    });
    const { id } = await repository.create(shared);
    now = 1_501;
    expect(await repository.getById(id)).toBeNull();
    repository.close();
  });

  it("removes the oldest links when the configured row limit is exceeded", async () => {
    let now = 1_000;
    const repository = new SqliteSharedRouteRepository(":memory:", {
      maxRows: 2,
      now: () => now,
    });
    const { id: firstId } = await repository.create(shared);
    now += 1;
    const { id: secondId } = await repository.create(shared);
    now += 1;
    const { id: thirdId } = await repository.create(shared);
    expect(await repository.getById(firstId)).toBeNull();
    expect(await repository.getById(secondId)).not.toBeNull();
    expect(await repository.getById(thirdId)).not.toBeNull();
    repository.close();
  });
});
