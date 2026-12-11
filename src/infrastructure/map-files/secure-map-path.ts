import { resolve, sep } from "node:path";

const ALLOWED_FILE = /^(?:manifest\.json|[a-z0-9][a-z0-9._-]*\.pmtiles)$/i;

function repeatedlyDecode(value: string): string {
  let decoded = value;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      throw new Error("Некорректно закодирован путь карты.");
    }
    if (next === decoded) return decoded;
    decoded = next;
  }
  return decoded;
}

export function resolveMapRequestPath(rootPath: string, rawParts: readonly string[]): string {
  if (rawParts.length === 0) throw new Error("Не указан файл карты.");
  const parts = rawParts.map((rawPart) => {
    const part = repeatedlyDecode(rawPart);
    if (
      !part
      || part === "."
      || part === ".."
      || part.includes("/")
      || part.includes("\\")
      || part.includes("\0")
      || /%2e|%2f|%5c/i.test(part)
    ) {
      throw new Error("Недопустимый путь карты.");
    }
    return part;
  });

  const fileName = parts.at(-1) as string;
  const isManifest = parts.length === 1 && fileName === "manifest.json";
  if (!isManifest && !ALLOWED_FILE.test(fileName)) {
    throw new Error("Разрешены только manifest.json и PMTiles-файлы.");
  }

  const root = resolve(/* turbopackIgnore: true */ rootPath);
  const candidate = resolve(/* turbopackIgnore: true */ root, ...parts);
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    throw new Error("Путь выходит за пределы каталога карт.");
  }
  return candidate;
}
