import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { OfflineMapQueueFullError, SqliteOfflineMapPackageRepository } from "./sqlite-offline-map-package.repository";

const request = (routeId: string) => ({
  routeId,
  routeRevision: "route-0",
  geometry: { type: "LineString" as const, coordinates: [[76.8, 43.2], [76.9, 43.3]] as [number, number][] },
  stops: [{ id: "one", coordinates: { lon: 76.9, lat: 43.3 } }],
});

describe("offline map package repository", () => {
  it("migrates legacy payload to nullable and clears completed job geometry", () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-map-payload-migration-"));
    const path = join(directory, "routecraft.db");
    const database = new DatabaseSync(path);
    database.exec(`CREATE TABLE offline_map_jobs (
      id TEXT PRIMARY KEY, route_id TEXT NOT NULL, route_revision TEXT NOT NULL, payload TEXT NOT NULL,
      status TEXT NOT NULL, stage TEXT, error TEXT, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE offline_map_packages (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL, segment_index INTEGER NOT NULL,
      FOREIGN KEY(job_id) REFERENCES offline_map_jobs(id) ON DELETE CASCADE
    )`);
    database.prepare("INSERT INTO offline_map_jobs VALUES ('legacy', 'route', 'revision', ?, 'ready', 'ready', NULL, 1, 2, 999999)")
      .run(JSON.stringify(request("route")));
    database.prepare("INSERT INTO offline_map_packages VALUES ('legacy-package', 'legacy', 0)").run();
    database.close();

    const repository = new SqliteOfflineMapPackageRepository(path, { now: () => 10 });
    repository.close();
    const migrated = new DatabaseSync(path);
    const payloadColumn = (migrated.prepare("PRAGMA table_info(offline_map_jobs)").all() as Array<{ name: string; notnull: number }>)
      .find((column) => column.name === "payload");
    expect(payloadColumn?.notnull).toBe(0);
    expect(migrated.prepare("SELECT payload FROM offline_map_jobs WHERE id = 'legacy'").get()).toEqual({ payload: null });
    expect(migrated.prepare("SELECT job_id FROM offline_map_packages WHERE id = 'legacy-package'").get()).toEqual({ job_id: "legacy" });
    expect(migrated.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    migrated.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("deletes cancelled jobs after the configured terminal retention period", async () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-map-terminal-retention-"));
    const path = join(directory, "routecraft.db");
    const first = new SqliteOfflineMapPackageRepository(path, { now: () => 100, terminalRetentionMs: 1_000 });
    const created = await first.create(request("route-cancelled-retention"));
    await first.cancel(created.packageId);
    first.close();

    const retained = new DatabaseSync(path);
    expect(retained.prepare("SELECT payload, status FROM offline_map_jobs WHERE id = ?").get(created.packageId))
      .toEqual({ payload: null, status: "cancelled" });
    retained.close();

    const cleanup = new SqliteOfflineMapPackageRepository(path, { now: () => 1_101, terminalRetentionMs: 1_000 });
    await expect(cleanup.get(created.packageId)).resolves.toBeNull();
    cleanup.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("queues only after an explicit create and deduplicates a route revision", async () => {
    const repository = new SqliteOfflineMapPackageRepository();
    const created = await repository.create(request("route-one"));
    const duplicate = await repository.create(request("route-one"));
    expect(created.status).toBe("queued");
    expect(duplicate.packageId).toBe(created.packageId);
    repository.close();
  });

  it("keeps the queue bounded", async () => {
    const repository = new SqliteOfflineMapPackageRepository(":memory:", { maxQueue: 1 });
    await repository.create(request("route-one"));
    await expect(repository.create(request("route-two"))).rejects.toBeInstanceOf(OfflineMapQueueFullError);
    repository.close();
  });

  it("cancels a queued job idempotently and allows the route to be queued again", async () => {
    const repository = new SqliteOfflineMapPackageRepository();
    const created = await repository.create(request("route-cancel"));
    await expect(repository.cancel(created.packageId)).resolves.toMatchObject({ status: "cancelled", stage: "cancelled" });
    await expect(repository.cancel(created.packageId)).resolves.toMatchObject({ status: "cancelled" });
    const retried = await repository.create(request("route-cancel"));
    expect(retried).toMatchObject({ status: "queued" });
    expect(retried.packageId).not.toBe(created.packageId);
    repository.close();
  });

  it("requeues a ready z18 package that predates tier coverage metadata", async () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-map-revision-"));
    const path = join(directory, "routecraft.db");
    const first = new SqliteOfflineMapPackageRepository(path);
    const created = await first.create(request("route-old-detail"));
    first.close();

    const database = new DatabaseSync(path);
    database.prepare("UPDATE offline_map_jobs SET status = 'ready', stage = 'ready' WHERE id = ?").run(created.packageId);
    database.prepare(`INSERT INTO offline_map_packages
      (id, job_id, route_id, route_revision, segment_index, from_stop_id, to_stop_id, file_name, size_bytes, bounds, min_zoom, max_zoom, status, created_at)
      VALUES (?, ?, ?, ?, 0, 'route-start', 'one', ?, 1024, '[76.8,43.2,76.9,43.3]', 5, 18, 'ready', ?)`)
      .run(`${created.packageId}-s001`, created.packageId, "route-old-detail", "route-0", `${created.packageId}-s001.pmtiles`, Date.now());
    database.close();

    const upgraded = new SqliteOfflineMapPackageRepository(path);
    const replacement = await upgraded.create(request("route-old-detail"));
    expect(replacement).toMatchObject({ packageId: created.packageId, status: "queued", packages: [] });
    upgraded.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("requeues legacy multi-segment packages that duplicate the route overview", async () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-map-overview-"));
    const path = join(directory, "routecraft.db");
    const first = new SqliteOfflineMapPackageRepository(path);
    const created = await first.create(request("route-duplicate-overview"));
    first.close();

    const database = new DatabaseSync(path);
    database.prepare("UPDATE offline_map_jobs SET status = 'ready', stage = 'ready' WHERE id = ?").run(created.packageId);
    const coverage = JSON.stringify({
      overview: { bounds: [71, 43, 77, 52], minZoom: 5, maxZoom: 9 },
      corridor: { bounds: [76, 43, 77, 44], minZoom: 10, maxZoom: 13 },
      stops: { bounds: [76, 43, 77, 44], minZoom: 14, maxZoom: 16 },
      stopDetail: { bounds: [76, 43, 77, 44], minZoom: 17, maxZoom: 18 },
    });
    const insert = database.prepare(`INSERT INTO offline_map_packages
      (id, job_id, route_id, route_revision, segment_index, leg_id, from_stop_id, to_stop_id, file_name, size_bytes, bounds, min_zoom, max_zoom, coverage, status, created_at)
      VALUES (?, ?, 'route-duplicate-overview', 'route-0', ?, ?, ?, ?, ?, 1024, '[71,43,77,52]', 5, 18, ?, 'ready', ?)`);
    insert.run(`${created.packageId}-s001`, created.packageId, 0, "leg:1:start:one", "route-start", "one", "one.pmtiles", coverage, Date.now());
    insert.run(`${created.packageId}-s002`, created.packageId, 1, "leg:2:one:two", "one", "two", "two.pmtiles", coverage, Date.now());
    database.close();

    const upgraded = new SqliteOfflineMapPackageRepository(path);
    const replacement = await upgraded.create(request("route-duplicate-overview"));
    expect(replacement).toMatchObject({ packageId: created.packageId, status: "queued", packages: [] });
    upgraded.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("tracks package access, reports catalog metrics and deletes the server job", async () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-map-metrics-"));
    const path = join(directory, "routecraft.db");
    const first = new SqliteOfflineMapPackageRepository(path);
    const created = await first.create(request("route-metrics"));
    first.close();
    const database = new DatabaseSync(path);
    database.prepare("UPDATE offline_map_jobs SET status = 'ready', stage = 'ready' WHERE id = ?").run(created.packageId);
    database.prepare(`INSERT INTO offline_map_packages
      (id, job_id, route_id, route_revision, segment_index, leg_id, from_stop_id, to_stop_id, file_name, size_bytes, bounds, min_zoom, max_zoom, coverage, status, created_at)
      VALUES (?, ?, 'route-metrics', 'route-0', 0, 'leg:1:start:one', 'route-start', 'one', 'metrics.pmtiles', 1234, '[76,43,77,44]', 5, 18, '{}', 'ready', 100)`)
      .run(`${created.packageId}-s001`, created.packageId);
    database.close();

    const repository = new SqliteOfflineMapPackageRepository(path, { now: () => 1_000, packageTtlMs: 1_000 });
    await expect(repository.touchPackageByFileName("metrics.pmtiles", 1_000, 0)).resolves.toBe(new Date(2_000).toISOString());
    expect(repository.getStorageMetrics()).toMatchObject({ catalogBytes: 1234, packageCount: 1, jobCount: 1, lastAccessedAt: new Date(1_000).toISOString() });
    await expect(repository.get(created.packageId)).resolves.toMatchObject({
      expiresAt: new Date(2_000).toISOString(),
      packages: [{ expiresAt: new Date(2_000).toISOString() }],
    });
    await expect(repository.delete(created.packageId)).resolves.toBe(true);
    await expect(repository.get(created.packageId)).resolves.toBeNull();
    repository.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("requeues a partial job without discarding ready segments", async () => {
    const directory = mkdtempSync(join(tmpdir(), "routecraft-map-resume-"));
    const path = join(directory, "routecraft.db");
    const first = new SqliteOfflineMapPackageRepository(path);
    const created = await first.create(request("route-resume"));
    first.close();
    const database = new DatabaseSync(path);
    database.prepare("UPDATE offline_map_jobs SET status = 'partial', stage = 'partial', error = 'segment failed' WHERE id = ?").run(created.packageId);
    const insert = database.prepare(`INSERT INTO offline_map_packages
      (id, job_id, route_id, route_revision, segment_index, leg_id, from_stop_id, to_stop_id, file_name, size_bytes, checksum, bounds, min_zoom, max_zoom, coverage, status, created_at)
      VALUES (?, ?, 'route-resume', 'route-0', ?, ?, ?, ?, ?, ?, 'sha', '[76,43,77,44]', 5, 18, '{}', ?, 100)`);
    insert.run(`${created.packageId}-s001`, created.packageId, 0, "leg:1:start:one", "route-start", "one", "ready.pmtiles", 100, "ready");
    insert.run(`${created.packageId}-s002`, created.packageId, 1, "leg:2:one:two", "one", "two", "failed.pmtiles", 0, "failed");
    database.close();

    const repository = new SqliteOfflineMapPackageRepository(path);
    const retried = await repository.create(request("route-resume"));
    expect(retried).toMatchObject({ status: "queued", packages: [{ packageId: `${created.packageId}-s001`, status: "ready" }] });
    repository.close();
    rmSync(directory, { recursive: true, force: true });
  });
});
