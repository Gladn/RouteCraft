import type { RouteCraftMapMode, RouteCraftMapTheme } from "./maplibre-style";

export const MAP_MODE_STORAGE_KEY = "routecraft:map-mode";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

export function readMapMode(storage?: ReadStorage, fallback: RouteCraftMapMode = "default"): RouteCraftMapMode {
  try {
    const value = (storage ?? localStorage).getItem(MAP_MODE_STORAGE_KEY);
    return value === "default" || value === "driver" ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writeMapMode(mode: RouteCraftMapMode, storage?: WriteStorage): void {
  try {
    (storage ?? localStorage).setItem(MAP_MODE_STORAGE_KEY, mode);
  } catch {
    // The preference is optional when browser storage is unavailable.
  }
}

export function detectApplicationMapTheme(root?: HTMLElement, colorScheme?: string): RouteCraftMapTheme {
  const element = root ?? (typeof document === "undefined" ? undefined : document.documentElement);
  const explicit = element?.dataset.theme;
  if (explicit === "light" || explicit === "dark") return explicit;
  const scheme = colorScheme ?? (element && typeof getComputedStyle === "function" ? getComputedStyle(element).colorScheme : "dark");
  return scheme.split(/\s+/).includes("light") && !scheme.split(/\s+/).includes("dark") ? "light" : "dark";
}
