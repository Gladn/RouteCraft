import { describe, expect, it } from "vitest";
import {
  detectApplicationMapTheme,
  MAP_MODE_STORAGE_KEY,
  readMapMode,
  writeMapMode,
} from "./map-preferences";

describe("map preferences", () => {
  it("persists only supported map modes", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    writeMapMode("driver", storage);
    expect(values.get(MAP_MODE_STORAGE_KEY)).toBe("driver");
    expect(readMapMode(storage)).toBe("driver");
    values.set(MAP_MODE_STORAGE_KEY, "unknown");
    expect(readMapMode(storage)).toBe("default");
  });

  it("follows the explicit application theme before color-scheme", () => {
    const root = { dataset: { theme: "light" } } as unknown as HTMLElement;
    expect(detectApplicationMapTheme(root, "dark")).toBe("light");
    delete root.dataset.theme;
    expect(detectApplicationMapTheme(root, "dark")).toBe("dark");
  });
});
