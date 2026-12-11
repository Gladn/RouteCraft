import { readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const staticRoot = join(projectRoot, ".next", "static");
const outputPath = join(projectRoot, "public", "pwa-chunks.json");

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  }));
  return nested.flat();
}

const assets = (await listFiles(staticRoot))
  .map((path) => `/_next/static/${relative(staticRoot, path).split(sep).join("/")}`)
  .sort();

await writeFile(outputPath, `${JSON.stringify({ version: 1, assets }, null, 2)}\n`, "utf8");
console.log(`PWA chunk manifest: ${assets.length} assets`);
