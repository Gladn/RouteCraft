#!/usr/bin/env node

import { mkdir, rename, stat, unlink } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const databasePath = resolve(process.env.ROUTECRAFT_DB_PATH ?? "/data/routecraft/db/routecraft.db");
const backupsPath = resolve(process.env.ROUTECRAFT_BACKUPS_PATH ?? "/data/routecraft/backups");
await stat(databasePath);
await mkdir(backupsPath, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const finalPath = join(backupsPath, `routecraft-${stamp}.db`);
const partialPath = `${finalPath}.partial`;
const source = new DatabaseSync(databasePath);
try {
  source.exec("PRAGMA busy_timeout = 5000");
  const escapedPath = partialPath.replaceAll("'", "''");
  source.exec(`VACUUM INTO '${escapedPath}'`);
} finally {
  source.close();
}

const backup = new DatabaseSync(partialPath, { readOnly: true });
try {
  const result = backup.prepare("PRAGMA integrity_check").get();
  if (!result || !Object.values(result).includes("ok")) throw new Error("SQLite backup integrity_check failed.");
} catch (error) {
  await unlink(partialPath).catch(() => undefined);
  throw error;
} finally {
  backup.close();
}
await rename(partialPath, finalPath);
console.log(basename(finalPath));
