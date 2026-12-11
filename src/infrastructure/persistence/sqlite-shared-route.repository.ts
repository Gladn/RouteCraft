import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SharedRouteRepository } from "@/application/ports/shared-route.repository";
import type { SharedRouteDto } from "@/domain/sharing/shared-route.types";
import { SHARED_ROUTE_RETENTION_MS } from "@/shared/config/shared-route-retention";

const DEFAULT_MAX_ROWS = 10_000;

export class SqliteSharedRouteRepository implements SharedRouteRepository {
  private readonly database: DatabaseSync;
  private readonly ttlMs: number;
  private readonly maxRows: number;
  private readonly now: () => number;

  constructor(
    databasePath = ":memory:",
    options: { ttlMs?: number; maxRows?: number; now?: () => number } = {},
  ) {
    if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
    this.database = new DatabaseSync(databasePath);
    this.ttlMs = options.ttlMs ?? SHARED_ROUTE_RETENTION_MS;
    this.maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
    this.now = options.now ?? Date.now;
    if (databasePath !== ":memory:") this.database.exec("PRAGMA journal_mode = WAL");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS shared_routes (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.migrateLegacyTable();
    this.cleanup();
  }

  private migrateLegacyTable(): void {
    const columns = this.database.prepare("PRAGMA table_info(shared_routes)").all() as { name: string }[];
    const names = new Set(columns.map((column) => column.name));
    if (!names.has("created_at")) this.database.exec("ALTER TABLE shared_routes ADD COLUMN created_at INTEGER");
    if (!names.has("expires_at")) this.database.exec("ALTER TABLE shared_routes ADD COLUMN expires_at INTEGER");
    const now = this.now();
    this.database.prepare("UPDATE shared_routes SET created_at = COALESCE(created_at, ?), expires_at = COALESCE(expires_at, ?)")
      .run(now, now + this.ttlMs);
  }

  private cleanup(): void {
    this.database.prepare("DELETE FROM shared_routes WHERE expires_at <= ?").run(this.now());
    this.database.prepare(`
      DELETE FROM shared_routes
      WHERE id IN (
        SELECT id FROM shared_routes ORDER BY created_at DESC LIMIT -1 OFFSET ?
      )
    `).run(this.maxRows);
  }

  async create(route: Omit<SharedRouteDto, "id" | "expiresAt">): Promise<{
    id: string;
    expiresAt: string;
  }> {
    this.cleanup();
    const insert = this.database.prepare(
      "INSERT INTO shared_routes (id, payload, created_at, expires_at) VALUES (?, ?, ?, ?)",
    );
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const id = randomBytes(16).toString("base64url");
      const createdAt = this.now();
      const expiresAt = createdAt + this.ttlMs;
      try {
        insert.run(
          id,
          JSON.stringify({ ...route, id, expiresAt: new Date(expiresAt).toISOString() }),
          createdAt,
          expiresAt,
        );
        this.cleanup();
        return { id, expiresAt: new Date(expiresAt).toISOString() };
      } catch {
        if (attempt === 2) throw new Error("Не удалось создать публичную ссылку.");
      }
    }
    throw new Error("Не удалось создать публичную ссылку.");
  }

  async getById(id: string): Promise<SharedRouteDto | null> {
    const row = this.database.prepare(
      "SELECT payload, expires_at FROM shared_routes WHERE id = ?",
    ).get(id) as { payload?: string; expires_at?: number } | undefined;
    if (!row?.payload) return null;
    if ((row.expires_at ?? 0) <= this.now()) {
      this.database.prepare("DELETE FROM shared_routes WHERE id = ?").run(id);
      return null;
    }
    try {
      const route = JSON.parse(row.payload) as SharedRouteDto;
      return {
        ...route,
        expiresAt: route.expiresAt ?? new Date(row.expires_at as number).toISOString(),
      };
    } catch {
      this.database.prepare("DELETE FROM shared_routes WHERE id = ?").run(id);
      return null;
    }
  }

  close(): void {
    this.database.close();
  }
}

const sharedGlobal = globalThis as typeof globalThis & {
  routeCraftSharedRouteRepository?: SqliteSharedRouteRepository;
};

const configuredPath = process.env.ROUTECRAFT_DB_PATH
  ?? process.env.SHARED_ROUTE_DATABASE_PATH
  ?? ":memory:";
export const sharedRouteRepository = sharedGlobal.routeCraftSharedRouteRepository
  ?? new SqliteSharedRouteRepository(configuredPath);

sharedGlobal.routeCraftSharedRouteRepository = sharedRouteRepository;
