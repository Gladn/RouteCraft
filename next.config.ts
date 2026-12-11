import type { NextConfig } from "next";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function addPathToHash(hash: ReturnType<typeof createHash>, path: string): void {
  const stats = statSync(path);
  if (stats.isDirectory()) {
    for (const name of readdirSync(path).sort()) {
      addPathToHash(hash, join(path, name));
    }
    return;
  }
  if (path.endsWith(".pmtiles") || path.endsWith("pwa-chunks.json") || path.endsWith("sw.js")) return;
  hash.update(path).update(readFileSync(path));
}

function routeCraftBuildId(): string {
  if (process.env.ROUTECRAFT_BUILD_ID) return process.env.ROUTECRAFT_BUILD_ID;
  const hash = createHash("sha256");
  for (const path of ["src", "public", "package.json", "package-lock.json"]) {
    addPathToHash(hash, join(process.cwd(), path));
  }
  return hash.digest("hex").slice(0, 16);
}

const buildId = routeCraftBuildId();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  generateBuildId: async () => buildId,
  env: {
    NEXT_PUBLIC_ROUTECRAFT_BUILD_ID: buildId,
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/maps/manifest.json",
        headers: [
          { key: "Cache-Control", value: "no-cache, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
