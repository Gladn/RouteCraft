import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import routeMapConfig from "../../../config/offline-route-maps.json";
import type {
  CreateOfflineMapPackageRequest,
  OfflineMapPackageJob,
  OfflineMapPackageStatus,
  OfflineRouteSegmentPackage,
} from "@/domain/offline-map/route-package";
import type { MapBounds, OfflineRouteSegmentCoverage } from "@/domain/offline-map/types";

type JobRow = {
  id: string;
  route_id: string;
  route_revision: string;
  status: OfflineMapPackageStatus;
  stage: OfflineMapPackageJob["stage"] | null;
  error: string | null;
  created_at: number;
  updated_at: number;
  expires_at: number;
};

type PackageRow = {
  id: string;
  route_id: string;
  route_revision: string;
  segment_index: number;
  leg_id: string | null;
  from_stop_id: string;
  to_stop_id: string;
  file_name: string;
  size_bytes: number;
  checksum: string | null;
  bounds: string;
  min_zoom: number;
  max_zoom: number;
  coverage: string | null;
  status: OfflineRouteSegmentPackage["status"];
  created_at: number;
  last_used_at: number | null;
};

export class OfflineMapQueueFullError extends Error {
  constructor() {
    super("Очередь подготовки офлайн-карт заполнена. Попробуйте немного позже.");
    this.name = "OfflineMapQueueFullError";
  }
}

function packageCoverage(entry: PackageRow): OfflineRouteSegmentCoverage | undefined {
  if (entry.coverage) {
    try { return JSON.parse(entry.coverage) as OfflineRouteSegmentCoverage; } catch { /* legacy row */ }
  }
  return undefined;
}

function migrateJobPayloadToNullable(database: DatabaseSync): void {
  const payload = (database.prepare("PRAGMA table_info(offline_map_jobs)").all() as Array<{ name: string; notnull: number }>)
    .find((column) => column.name === "payload");
  if (!payload?.notnull) return;
  const foreignKeysEnabled = (database.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys === 1;
  if (foreignKeysEnabled) database.exec("PRAGMA foreign_keys = OFF");
  try {
    database.exec("BEGIN IMMEDIATE");
    try {
      database.exec(`
      CREATE TABLE offline_map_jobs_nullable (
        id TEXT PRIMARY KEY,
        route_id TEXT NOT NULL,
        route_revision TEXT NOT NULL,
        payload TEXT,
        status TEXT NOT NULL,
        stage TEXT,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      INSERT INTO offline_map_jobs_nullable
        (id, route_id, route_revision, payload, status, stage, error, created_at, updated_at, expires_at)
        SELECT id, route_id, route_revision, payload, status, stage, error, created_at, updated_at, expires_at
        FROM offline_map_jobs;
      DROP TABLE offline_map_jobs;
      ALTER TABLE offline_map_jobs_nullable RENAME TO offline_map_jobs;
      CREATE UNIQUE INDEX offline_map_jobs_route_revision ON offline_map_jobs(route_id, route_revision);
      CREATE INDEX offline_map_jobs_status_created ON offline_map_jobs(status, created_at);
      `);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  } finally {
    if (foreignKeysEnabled) database.exec("PRAGMA foreign_keys = ON");
  }
}

export class SqliteOfflineMapPackageRepository {
  private readonly database: DatabaseSync;
  private readonly maxQueue: number;
  private readonly ttlMs: number;
  private readonly terminalRetentionMs: number;
  private readonly packageTtlMs: number;
  private readonly now: () => number;

  constructor(databasePath = ":memory:", options: { maxQueue?: number; ttlMs?: number; terminalRetentionMs?: number; packageTtlMs?: number; now?: () => number } = {}) {
    if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
    this.database = new DatabaseSync(databasePath);
    this.maxQueue = options.maxQueue ?? routeMapConfig.maximumQueueSize;
    this.ttlMs = options.ttlMs ?? routeMapConfig.jobTtlDays * 86_400_000;
    this.terminalRetentionMs = options.terminalRetentionMs ?? routeMapConfig.terminalJobRetentionDays * 86_400_000;
    this.packageTtlMs = options.packageTtlMs ?? routeMapConfig.packageTtlDays * 86_400_000;
    this.now = options.now ?? Date.now;
    if (databasePath !== ":memory:") this.database.exec("PRAGMA journal_mode = WAL");
    this.database.exec("PRAGMA busy_timeout = 5000");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS offline_map_jobs (
        id TEXT PRIMARY KEY,
        route_id TEXT NOT NULL,
        route_revision TEXT NOT NULL,
        payload TEXT,
        status TEXT NOT NULL,
        stage TEXT,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS offline_map_jobs_route_revision
        ON offline_map_jobs(route_id, route_revision);
      CREATE INDEX IF NOT EXISTS offline_map_jobs_status_created
        ON offline_map_jobs(status, created_at);
      CREATE TABLE IF NOT EXISTS offline_map_packages (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        route_id TEXT NOT NULL,
        route_revision TEXT NOT NULL,
        segment_index INTEGER NOT NULL,
        leg_id TEXT,
        from_stop_id TEXT NOT NULL,
        to_stop_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        checksum TEXT,
        bounds TEXT NOT NULL DEFAULT '[0,0,0,0]',
        min_zoom INTEGER NOT NULL DEFAULT 0,
        max_zoom INTEGER NOT NULL DEFAULT 0,
        coverage TEXT,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER,
        FOREIGN KEY(job_id) REFERENCES offline_map_jobs(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS offline_map_packages_job ON offline_map_packages(job_id, segment_index);
    `);
    migrateJobPayloadToNullable(this.database);
    const packageColumns = new Set((this.database.prepare("PRAGMA table_info(offline_map_packages)").all() as Array<{ name: string }>).map((column) => column.name));
    if (!packageColumns.has("leg_id")) this.database.exec("ALTER TABLE offline_map_packages ADD COLUMN leg_id TEXT");
    if (!packageColumns.has("coverage")) this.database.exec("ALTER TABLE offline_map_packages ADD COLUMN coverage TEXT");
    this.cleanupExpired();
  }

  private cleanupExpired(): void {
    const now = this.now();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database.prepare("UPDATE offline_map_jobs SET status = 'expired', payload = NULL, updated_at = ? WHERE expires_at <= ? AND status NOT IN ('expired', 'ready', 'partial', 'preparing', 'validating')").run(now, now);
      this.database.prepare("UPDATE offline_map_jobs SET payload = NULL WHERE payload IS NOT NULL AND status IN ('ready', 'partial', 'failed', 'cancelled', 'expired')").run();
      const cutoff = now - this.terminalRetentionMs;
      this.database.prepare(`DELETE FROM offline_map_packages WHERE job_id IN (
        SELECT id FROM offline_map_jobs WHERE status IN ('expired', 'cancelled', 'failed') AND updated_at < ?
      )`).run(cutoff);
      this.database.prepare("DELETE FROM offline_map_jobs WHERE status IN ('expired', 'cancelled', 'failed') AND updated_at < ?").run(cutoff);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async create(input: CreateOfflineMapPackageRequest): Promise<OfflineMapPackageJob> {
    this.cleanupExpired();
    let existing = this.database.prepare("SELECT * FROM offline_map_jobs WHERE route_id = ? AND route_revision = ?")
      .get(input.routeId, input.routeRevision) as JobRow | undefined;
    if (existing?.status === "cancelled") {
      this.database.prepare("UPDATE offline_map_jobs SET route_revision = ? WHERE id = ?")
        .run(`${input.routeRevision}:cancelled:${existing.id}`, existing.id);
      existing = undefined;
    }
    if (existing && !["partial", "failed", "expired", "ready", "cancelled"].includes(existing.status)) return this.toJob(existing);
    if (existing?.status === "ready") {
      const packages = this.database.prepare("SELECT * FROM offline_map_packages WHERE job_id = ? ORDER BY segment_index")
        .all(existing.id) as PackageRow[];
      const overviewPackages = packages.filter((entry) => packageCoverage(entry)?.overview);
      if (packages.length > 0
        && packages.every((entry) => entry.coverage && entry.leg_id && entry.max_zoom >= routeMapConfig.stopMaxZoom)
        && overviewPackages.length === 1
        && overviewPackages[0].segment_index === 0) return this.toJob(existing);
    }
    const queued = this.database.prepare("SELECT COUNT(*) AS count FROM offline_map_jobs WHERE status IN ('queued', 'preparing', 'validating')")
      .get() as { count: number };
    if (queued.count >= this.maxQueue) throw new OfflineMapQueueFullError();
    const now = this.now();
    const id = existing?.id ?? `map-${randomBytes(12).toString("hex")}`;
    if (existing) {
      if (["partial", "failed"].includes(existing.status)) {
        this.database.prepare("DELETE FROM offline_map_packages WHERE job_id = ? AND status != 'ready'").run(id);
      } else {
        this.database.prepare("DELETE FROM offline_map_packages WHERE job_id = ?").run(id);
      }
      this.database.prepare(`UPDATE offline_map_jobs SET payload = ?, status = 'queued', stage = 'queued', error = NULL, created_at = ?, updated_at = ?, expires_at = ? WHERE id = ?`)
        .run(JSON.stringify(input), now, now, now + this.ttlMs, id);
      return this.get(id) as Promise<OfflineMapPackageJob>;
    }
    this.database.prepare(`
      INSERT INTO offline_map_jobs (id, route_id, route_revision, payload, status, stage, created_at, updated_at, expires_at)
      VALUES (?, ?, ?, ?, 'queued', 'queued', ?, ?, ?)
    `).run(id, input.routeId, input.routeRevision, JSON.stringify(input), now, now, now + this.ttlMs);
    return this.get(id) as Promise<OfflineMapPackageJob>;
  }

  async get(id: string): Promise<OfflineMapPackageJob | null> {
    this.cleanupExpired();
    const row = this.database.prepare("SELECT * FROM offline_map_jobs WHERE id = ?").get(id) as JobRow | undefined;
    return row ? this.toJob(row) : null;
  }

  async cancel(id: string): Promise<OfflineMapPackageJob | null> {
    const existing = this.database.prepare("SELECT * FROM offline_map_jobs WHERE id = ?").get(id) as JobRow | undefined;
    if (!existing) return null;
    if (!["queued", "preparing", "validating"].includes(existing.status)) return this.toJob(existing);
    const now = this.now();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database.prepare(`UPDATE offline_map_jobs
        SET payload = NULL, status = 'cancelled', stage = 'cancelled', error = NULL, updated_at = ?
        WHERE id = ? AND status IN ('queued', 'preparing', 'validating')`).run(now, id);
      this.database.prepare(`UPDATE offline_map_packages SET status = 'cancelled'
        WHERE job_id = ? AND status IN ('preparing', 'validating')`).run(id);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
    return this.get(id);
  }

  async delete(id: string): Promise<boolean> {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database.prepare("DELETE FROM offline_map_packages WHERE job_id = ?").run(id);
      const deleted = this.database.prepare("DELETE FROM offline_map_jobs WHERE id = ?").run(id).changes > 0;
      this.database.exec("COMMIT");
      return deleted;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async touchPackageByFileName(fileName: string, now = this.now(), minimumIntervalMs = 300_000): Promise<string | null> {
    this.database.prepare(`UPDATE offline_map_packages
      SET last_used_at = ?
      WHERE file_name = ? AND status = 'ready' AND (last_used_at IS NULL OR last_used_at <= ?)`)
      .run(now, fileName, now - minimumIntervalMs);
    const entry = this.database.prepare("SELECT created_at, last_used_at FROM offline_map_packages WHERE file_name = ? AND status = 'ready'")
      .get(fileName) as { created_at: number; last_used_at: number | null } | undefined;
    return entry ? new Date((entry.last_used_at ?? entry.created_at) + this.packageTtlMs).toISOString() : null;
  }

  getStorageMetrics(): { catalogBytes: number; packageCount: number; jobCount: number; lastAccessedAt?: string } {
    const packages = this.database.prepare(`SELECT
      COALESCE(SUM(size_bytes), 0) AS catalog_bytes,
      COUNT(*) AS package_count,
      MAX(COALESCE(last_used_at, created_at)) AS last_accessed_at
      FROM offline_map_packages WHERE status = 'ready'`).get() as {
        catalog_bytes: number;
        package_count: number;
        last_accessed_at: number | null;
      };
    const jobs = this.database.prepare("SELECT COUNT(*) AS job_count FROM offline_map_jobs WHERE status IN ('ready', 'partial')").get() as { job_count: number };
    return {
      catalogBytes: packages.catalog_bytes,
      packageCount: packages.package_count,
      jobCount: jobs.job_count,
      lastAccessedAt: packages.last_accessed_at ? new Date(packages.last_accessed_at).toISOString() : undefined,
    };
  }

  private toJob(row: JobRow): OfflineMapPackageJob {
    const packageRows = this.database.prepare("SELECT * FROM offline_map_packages WHERE job_id = ? ORDER BY segment_index")
      .all(row.id) as PackageRow[];
    const packageExpiresAt = (entry: PackageRow) => (entry.last_used_at ?? entry.created_at) + this.packageTtlMs;
    const readyExpirations = packageRows.filter((entry) => entry.status === "ready").map(packageExpiresAt);
    const jobExpiresAt = readyExpirations.length && ["ready", "partial", "failed"].includes(row.status)
      ? Math.max(...readyExpirations)
      : row.expires_at;
    return {
      packageId: row.id,
      routeId: row.route_id,
      routeRevision: row.route_revision,
      status: row.status,
      stage: row.stage ?? undefined,
      error: row.error ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      expiresAt: new Date(jobExpiresAt).toISOString(),
      packages: packageRows.map((entry) => {
        const bounds = JSON.parse(entry.bounds) as MapBounds;
        return {
        packageId: entry.id,
        routeId: entry.route_id,
        routeRevision: entry.route_revision,
        segmentIndex: entry.segment_index,
        legId: entry.leg_id ?? undefined,
        fromStopId: entry.from_stop_id,
        toStopId: entry.to_stop_id,
        fileName: entry.file_name,
        url: `/maps/routes/${entry.file_name}`,
        sizeBytes: entry.size_bytes,
        checksum: entry.checksum ?? undefined,
        bounds,
        minZoom: entry.min_zoom,
        maxZoom: entry.max_zoom,
        coverage: packageCoverage(entry),
        status: entry.status,
        createdAt: new Date(entry.created_at).toISOString(),
        lastUsedAt: entry.last_used_at ? new Date(entry.last_used_at).toISOString() : undefined,
        expiresAt: entry.status === "ready" ? new Date(packageExpiresAt(entry)).toISOString() : undefined,
        };
      }),
    };
  }

  close(): void { this.database.close(); }
}

const globalRepository = globalThis as typeof globalThis & {
  routeCraftOfflineMapPackageRepository?: SqliteOfflineMapPackageRepository;
};
const databasePath = process.env.ROUTECRAFT_DB_PATH ?? ":memory:";
export const offlineMapPackageRepository = globalRepository.routeCraftOfflineMapPackageRepository
  ?? new SqliteOfflineMapPackageRepository(databasePath);
globalRepository.routeCraftOfflineMapPackageRepository = offlineMapPackageRepository;
