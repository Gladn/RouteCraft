"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { RouteCraftMapMode } from "./maplibre-style";
import {
  detectApplicationMapTheme,
  readMapMode,
  writeMapMode,
} from "./map-preferences";

const MAP_MODE_EVENT = "routecraft:map-mode-changed";

function subscribeMapMode(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(MAP_MODE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(MAP_MODE_EVENT, listener);
  };
}

function subscribeTheme(listener: () => void): () => void {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const observer = new MutationObserver(listener);
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
  media.addEventListener("change", listener);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", listener);
  };
}

export function useMapPreferences(defaultMode: RouteCraftMapMode = "default") {
  const mode = useSyncExternalStore(
    subscribeMapMode,
    () => readMapMode(undefined, defaultMode),
    () => defaultMode,
  );
  const theme = useSyncExternalStore(
    subscribeTheme,
    () => detectApplicationMapTheme(),
    () => "dark" as const,
  );
  const setMode = useCallback((value: RouteCraftMapMode) => {
    writeMapMode(value);
    window.dispatchEvent(new Event(MAP_MODE_EVENT));
  }, []);
  return { mode, setMode, theme };
}
