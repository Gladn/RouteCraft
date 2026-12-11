import { cp, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const standaloneRoot = join(projectRoot, ".next", "standalone");
await mkdir(join(standaloneRoot, ".next"), { recursive: true });
await cp(join(projectRoot, ".next", "static"), join(standaloneRoot, ".next", "static"), { recursive: true, force: true });
await cp(join(projectRoot, "public"), join(standaloneRoot, "public"), { recursive: true, force: true });
console.log("Standalone assets prepared");
