import { describe, expect, it, vi } from "vitest";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  corridorFeatureCollection,
  buildSegmentCoverage,
  CancelledJobError,
  cleanupTerminalJobRows,
  cleanupCancelledJobArtifacts,
  cleanupExpiredServerPackages,
  buildTieredExtractionPlan,
  enforceServerCatalogLimits,
  estimateSegmentPackageBytes,
  incompleteJobStatus,
  initializeDatabase,
  recoverInterruptedJobs,
  reusableSegmentPackageBytes,
  runProcess,
  sha256File,
  simplifyGeometry,
  splitRouteByStops,
  stopZonesFeatureCollection,
  validatePmtiles,
} from "./route-map-worker.mjs";

describe("route map worker geometry", () => {
  it("uses the actual route corridor instead of a country-sized bounding rectangle", () => {
    const route = [[76.8, 43.2], [76.9, 43.21], [77.0, 43.3]];
    const corridor = corridorFeatureCollection(route, 1_000);
    expect(corridor.features).toHaveLength(2);
    expect(corridor.features.every((feature) => feature.geometry.type === "Polygon")).toBe(true);
  });

  it("splits long geometry sequentially at ordered stops", () => {
    const route = [[0, 0], [1, 1], [2, 2], [3, 3]];
    const legs = splitRouteByStops(route, [
      { id: "one", coordinates: { lon: 2, lat: 2 } },
      { id: "two", coordinates: { lon: 3, lat: 3 } },
    ]);
    expect(legs).toEqual([route.slice(0, 3), route.slice(2)]);
  });

  it("simplifies detailed geometry while retaining endpoints", () => {
    const route = [[0, 0], [.000001, .000001], [.1, .1]];
    expect(simplifyGeometry(route, 25)).toEqual([[0, 0], [.1, .1]]);
  });

  it("estimates a bounded positive package before extraction", () => {
    const estimate = estimateSegmentPackageBytes([[76.8, 43.2], [76.9, 43.3]], {
      corridorMeters: 1_800,
      stopRadiusMeters: 750,
      stopDetailRadiusMeters: 220,
      overviewCorridorMeters: 12_000,
      overviewMinZoom: 5,
      overviewMaxZoom: 9,
      corridorMaxZoom: 13,
      stopDetailMinZoom: 17,
      stopMaxZoom: 18,
    });
    expect(estimate).toBeGreaterThan(0);
    expect(estimate).toBeLessThan(200 * 1024 * 1024);
  });

  it("does not count the full-route overview in subsequent segment estimates", () => {
    const options = {
      corridorMeters: 1_800,
      stopRadiusMeters: 750,
      stopDetailRadiusMeters: 220,
      overviewCorridorMeters: 12_000,
      overviewMinZoom: 5,
      overviewMaxZoom: 9,
      corridorMaxZoom: 13,
      stopDetailMinZoom: 17,
      stopMaxZoom: 18,
    };
    const leg = [[76.8, 43.2], [76.9, 43.3]];
    const fullRoute = [[76.8, 43.2], [71.43, 51.128]];
    expect(estimateSegmentPackageBytes(leg, options, fullRoute, false))
      .toBeLessThan(estimateSegmentPackageBytes(leg, options, fullRoute, true));
  });

  it("limits z17-z18 extraction to compact areas around stops", () => {
    const options = { overviewMinZoom: 5, overviewMaxZoom: 9, corridorMaxZoom: 13, stopDetailMinZoom: 17, stopMaxZoom: 18 };
    const region = { type: "FeatureCollection", features: [] };
    const stopDetails = { type: "FeatureCollection", features: [{ id: "detail" }] };
    const plan = buildTieredExtractionPlan(options, region, region, region, stopDetails);
    expect(plan.map(({ min, max }) => [min, max])).toEqual([[5, 9], [10, 13], [14, 16], [17, 18]]);
    expect(plan.at(-1)?.region).toBe(stopDetails);
  });

  it("does not create a high-zoom chord between distant stops", () => {
    const almaty = { lon: 76.886, lat: 43.238 };
    const astana = { lon: 71.43, lat: 51.128 };
    const zones = stopZonesFeatureCollection([almaty, astana], 750);
    expect(zones.features).toHaveLength(2);
    expect(zones.features.every((feature) => feature.geometry.coordinates[0].length === 17)).toBe(true);
    for (const feature of zones.features) {
      const longitudes = feature.geometry.coordinates[0].map(([lon]) => lon);
      const latitudes = feature.geometry.coordinates[0].map(([, lat]) => lat);
      expect(Math.max(...longitudes) - Math.min(...longitudes)).toBeLessThan(.03);
      expect(Math.max(...latitudes) - Math.min(...latitudes)).toBeLessThan(.03);
    }
  });

  it("includes the route overview only in the first segment package", () => {
    const options = { overviewMinZoom: 5, overviewMaxZoom: 9, corridorMaxZoom: 13, stopDetailMinZoom: 17, stopMaxZoom: 18 };
    const region = { type: "FeatureCollection", features: [] };
    const first = buildTieredExtractionPlan(options, region, region, region, region, true);
    const subsequent = buildTieredExtractionPlan(options, null, region, region, region, false);
    expect(first.map(({ name }) => name)).toEqual(["overview", "corridor", "stops", "stop-details"]);
    expect(subsequent.map(({ name, min, max }) => [name, min, max])).toEqual([
      ["corridor", 10, 13],
      ["stops", 14, 16],
      ["stop-details", 17, 18],
    ]);
  });

  it("stores separate overview, corridor and stop-detail coverage with zoom ranges", () => {
    const options = { overviewMinZoom: 5, overviewMaxZoom: 9, corridorMaxZoom: 13, stopDetailMinZoom: 17, stopMaxZoom: 18 };
    const overview = corridorFeatureCollection([[76.5, 43], [77.5, 44]], 12_000);
    const corridor = corridorFeatureCollection([[76.8, 43.2], [76.9, 43.3]], 1_800);
    const points = [{ lon: 76.8, lat: 43.2 }, { lon: 76.9, lat: 43.3 }];
    const stops = stopZonesFeatureCollection(points, 750);
    const detail = stopZonesFeatureCollection(points, 220);
    const coverage = buildSegmentCoverage(options, overview, corridor, stops, detail);
    expect(coverage).toMatchObject({
      overview: { minZoom: 5, maxZoom: 9 },
      corridor: { minZoom: 10, maxZoom: 13 },
      stops: { minZoom: 14, maxZoom: 16 },
      stopDetail: { minZoom: 17, maxZoom: 18 },
    });
    expect(coverage.stopDetail.bounds).not.toEqual(coverage.overview.bounds);
    expect(coverage.stopDetail.zones).toHaveLength(2);

    const subsequentCoverage = buildSegmentCoverage(options, null, corridor, stops, detail, false);
    expect(subsequentCoverage).not.toHaveProperty("overview");
  });
});

describe("route map worker streaming validation", () => {
  function catalogDatabase() {
    const database = new DatabaseSync(":memory:");
    database.exec(`
      CREATE TABLE offline_map_jobs (id TEXT PRIMARY KEY, status TEXT, stage TEXT, updated_at INTEGER, expires_at INTEGER, payload TEXT);
      CREATE TABLE offline_map_packages (id TEXT PRIMARY KEY, job_id TEXT, file_name TEXT, size_bytes INTEGER, status TEXT, created_at INTEGER, last_used_at INTEGER);
    `);
    return database;
  }

  it("creates nullable payload storage and purges old terminal rows", () => {
    const database = new DatabaseSync(":memory:");
    initializeDatabase(database);
    const payloadColumn = database.prepare("PRAGMA table_info(offline_map_jobs)").all().find((column) => column.name === "payload");
    expect(payloadColumn?.notnull).toBe(0);
    const insertJob = database.prepare(`INSERT INTO offline_map_jobs
      (id, route_id, route_revision, payload, status, stage, created_at, updated_at, expires_at)
      VALUES (?, ?, ?, '{"geometry":[]}', ?, ?, 1, ?, 999999)`);
    insertJob.run("ready", "route-ready", "rev-ready", "ready", "ready", 100);
    insertJob.run("old-cancelled", "route-old", "rev-old", "cancelled", "cancelled", 100);
    insertJob.run("recent-failed", "route-recent", "rev-recent", "failed", null, 900);
    database.prepare(`INSERT INTO offline_map_packages
      (id, job_id, route_id, route_revision, segment_index, from_stop_id, to_stop_id, file_name, status, created_at)
      VALUES ('old-package', 'old-cancelled', 'route-old', 'rev-old', 0, 'start', 'stop', 'old.pmtiles', 'cancelled', 1)`).run();

    expect(cleanupTerminalJobRows(database, 1_000, 500)).toBe(1);
    expect(database.prepare("SELECT payload FROM offline_map_jobs WHERE id = 'ready'").get()).toEqual({ payload: null });
    expect(database.prepare("SELECT payload FROM offline_map_jobs WHERE id = 'recent-failed'").get()).toEqual({ payload: null });
    expect(database.prepare("SELECT id FROM offline_map_jobs WHERE id = 'old-cancelled'").get()).toBeUndefined();
    expect(database.prepare("SELECT id FROM offline_map_packages WHERE id = 'old-package'").get()).toBeUndefined();
    database.close();
  });

  it("preserves segment metadata while migrating a legacy job table", () => {
    const database = new DatabaseSync(":memory:");
    database.exec(`
      CREATE TABLE offline_map_jobs (
        id TEXT PRIMARY KEY, route_id TEXT NOT NULL, route_revision TEXT NOT NULL, payload TEXT NOT NULL,
        status TEXT NOT NULL, stage TEXT, error TEXT, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE TABLE offline_map_packages (
        id TEXT PRIMARY KEY, job_id TEXT NOT NULL, segment_index INTEGER NOT NULL,
        FOREIGN KEY(job_id) REFERENCES offline_map_jobs(id) ON DELETE CASCADE
      );
      INSERT INTO offline_map_jobs VALUES ('legacy', 'route', 'revision', '{"geometry":[]}', 'ready', 'ready', NULL, 1, 2, 999999);
      INSERT INTO offline_map_packages VALUES ('segment', 'legacy', 0);
    `);

    initializeDatabase(database);

    const payloadColumn = database.prepare("PRAGMA table_info(offline_map_jobs)").all().find((column) => column.name === "payload");
    expect(payloadColumn?.notnull).toBe(0);
    expect(database.prepare("SELECT job_id FROM offline_map_packages WHERE id = 'segment'").get()).toEqual({ job_id: "legacy" });
    expect(database.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    database.close();
  });

  it("returns interrupted jobs to the queue after a worker restart", () => {
    const database = new DatabaseSync(":memory:");
    database.exec("CREATE TABLE offline_map_jobs (id TEXT PRIMARY KEY, status TEXT, stage TEXT, error TEXT, updated_at INTEGER, expires_at INTEGER)");
    database.prepare("INSERT INTO offline_map_jobs VALUES (?, 'validating', 'validating-map', 'interrupted', 1, ?)").run("job-1", Date.now() + 60_000);
    expect(recoverInterruptedJobs(database, 10)).toBe(1);
    expect(database.prepare("SELECT status, stage, error FROM offline_map_jobs WHERE id = ?").get("job-1")).toEqual({ status: "queued", stage: "queued", error: null });
    database.close();
  });

  it("calculates SHA-256 through a file stream", async () => {
    const directory = join(tmpdir(), `routecraft-worker-${randomUUID()}`);
    await mkdir(directory);
    const path = join(directory, "file.pmtiles");
    await writeFile(path, "streamed");
    expect(await sha256File(path)).toBe("97a78c00831554f7cc9745e8f6732edcfb571cf548a8d12b48a6e3fc31e5e3e6");
    await rm(directory, { recursive: true, force: true });
  });

  it("rejects an invalid header before invoking the CLI", async () => {
    const directory = join(tmpdir(), `routecraft-worker-${randomUUID()}`);
    await mkdir(directory);
    const path = join(directory, "bad.pmtiles");
    await writeFile(path, Buffer.alloc(200));
    const run = vi.fn();
    await expect(validatePmtiles(path, [0, 0, 1, 1], {
      pmtilesBin: "pmtiles", taskTimeoutMs: 1_000, overviewMinZoom: 5, stopMaxZoom: 18,
    }, run)).rejects.toThrow("header");
    expect(run).not.toHaveBeenCalled();
    await rm(directory, { recursive: true, force: true });
  });

  it("terminates an active CLI process when the job is cancelled", async () => {
    let cancelled = false;
    const timer = setTimeout(() => { cancelled = true; }, 25);
    await expect(runProcess(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], 10_000, () => cancelled))
      .rejects.toBeInstanceOf(CancelledJobError);
    clearTimeout(timer);
  });

  it("removes partial output without deleting a retained working package", async () => {
    const directory = join(tmpdir(), `routecraft-cancel-${randomUUID()}`);
    await mkdir(join(directory, "retained.pmtiles.partial.work"), { recursive: true });
    await writeFile(join(directory, "retained.pmtiles"), "working");
    await writeFile(join(directory, "retained.pmtiles.partial"), "partial");
    const database = new DatabaseSync(":memory:");
    database.exec("CREATE TABLE offline_map_packages (job_id TEXT, file_name TEXT, status TEXT)");
    database.prepare("INSERT INTO offline_map_packages VALUES ('job', 'retained.pmtiles', 'cancelled')").run();
    await cleanupCancelledJobArtifacts(database, directory, "job");
    expect(await readFile(join(directory, "retained.pmtiles"), "utf8")).toBe("working");
    await expect(readFile(join(directory, "retained.pmtiles.partial"))).rejects.toThrow();
    await expect(readFile(join(directory, "retained.pmtiles.partial.work"))).rejects.toThrow();
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("expires ready packages by last access while retaining recently used files", async () => {
    const now = 10_000;
    const directory = join(tmpdir(), `routecraft-ttl-${randomUUID()}`);
    await mkdir(directory);
    await writeFile(join(directory, "old.pmtiles"), "old");
    await writeFile(join(directory, "recent.pmtiles"), "recent");
    const database = catalogDatabase();
    const insertJob = database.prepare("INSERT INTO offline_map_jobs VALUES (?, 'ready', 'ready', 1, 1, 'payload')");
    insertJob.run("old");
    insertJob.run("recent");
    const insertPackage = database.prepare("INSERT INTO offline_map_packages VALUES (?, ?, ?, 10, 'ready', ?, ?)");
    insertPackage.run("old-p", "old", "old.pmtiles", 1_000, null);
    insertPackage.run("recent-p", "recent", "recent.pmtiles", 1_000, 9_500);

    expect(await cleanupExpiredServerPackages(database, directory, now, 2_000)).toBe(1);
    await expect(readFile(join(directory, "old.pmtiles"))).rejects.toThrow();
    await expect(readFile(join(directory, "recent.pmtiles"), "utf8")).resolves.toBe("recent");
    expect(database.prepare("SELECT status FROM offline_map_jobs WHERE id = 'old'").get()).toEqual({ status: "expired" });
    expect(database.prepare("SELECT status FROM offline_map_jobs WHERE id = 'recent'").get()).toEqual({ status: "ready" });
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("evicts the least recently accessed job to enforce the catalog limit", async () => {
    const directory = join(tmpdir(), `routecraft-quota-${randomUUID()}`);
    await mkdir(directory);
    await writeFile(join(directory, "old.pmtiles"), "old");
    await writeFile(join(directory, "new.pmtiles"), "new");
    const database = catalogDatabase();
    const insertJob = database.prepare("INSERT INTO offline_map_jobs VALUES (?, 'ready', 'ready', 1, 999999, 'payload')");
    database.prepare("INSERT INTO offline_map_jobs VALUES (?, 'partial', 'partial', 1, 999999, 'payload')").run("old");
    insertJob.run("new");
    const insertPackage = database.prepare("INSERT INTO offline_map_packages VALUES (?, ?, ?, 60, 'ready', ?, ?)");
    insertPackage.run("old-p", "old", "old.pmtiles", 1, 10);
    insertPackage.run("new-p", "new", "new.pmtiles", 1, 20);

    const result = await enforceServerCatalogLimits(database, directory, {
      maximumCatalogSizeBytes: 100,
      maximumCatalogPackageCount: 10,
    }, 30);
    expect(result).toMatchObject({ catalogBytes: 60, packageCount: 1, removedJobIds: ["old"] });
    await expect(readFile(join(directory, "old.pmtiles"))).rejects.toThrow();
    await expect(readFile(join(directory, "new.pmtiles"), "utf8")).resolves.toBe("new");
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("reuses a validated ready segment and marks an incomplete job as partial", async () => {
    const directory = join(tmpdir(), `routecraft-resume-${randomUUID()}`);
    await mkdir(directory);
    await writeFile(join(directory, "segment.pmtiles"), "ready");
    const database = new DatabaseSync(":memory:");
    database.exec(`CREATE TABLE offline_map_packages (
      id TEXT PRIMARY KEY, job_id TEXT, status TEXT, file_name TEXT, size_bytes INTEGER,
      checksum TEXT, min_zoom INTEGER, max_zoom INTEGER, coverage TEXT,
      from_stop_id TEXT, to_stop_id TEXT
    )`);
    const checksum = createHash("sha256").update("ready").digest("hex");
    database.prepare("INSERT INTO offline_map_packages VALUES (?, 'job', 'ready', 'segment.pmtiles', 5, ?, 5, 18, '{}', 'start', 'one')")
      .run("job-s001", checksum);
    const options = { overviewMinZoom: 5, overviewMaxZoom: 9, stopMaxZoom: 18 };

    await expect(reusableSegmentPackageBytes(database, directory, "job", 0, "start", "one", options)).resolves.toBe(5);
    expect(incompleteJobStatus(database, "job")).toBe("partial");
    expect(database.prepare("SELECT status FROM offline_map_packages WHERE id = 'job-s001'").get()).toEqual({ status: "ready" });
    database.close();
    await rm(directory, { recursive: true, force: true });
  });
});
