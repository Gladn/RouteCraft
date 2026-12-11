"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_TRIP_SETTINGS, tripSettingsRepository } from "@/infrastructure/persistence/indexed-db-trip-settings.repository";

export type PreTripSettingsController = {
  keepScreenAwakeDuringTrip: boolean;
  loaded: boolean;
  error: string | null;
  setKeepScreenAwakeDuringTrip(enabled: boolean): Promise<void>;
};

export function usePreTripSettings(): PreTripSettingsController {
  const [keepScreenAwakeDuringTrip, setKeepScreenAwakeState] = useState(
    DEFAULT_TRIP_SETTINGS.keepScreenAwakeDuringTrip,
  );
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void tripSettingsRepository.get().then((settings) => {
      if (!current) return;
      setKeepScreenAwakeState(settings.keepScreenAwakeDuringTrip);
      setLoaded(true);
    }).catch(() => {
      if (!current) return;
      setLoaded(true);
      setError("Не удалось загрузить настройки поездки. Используются значения по умолчанию.");
    });
    return () => { current = false; };
  }, []);

  const setKeepScreenAwakeDuringTrip = useCallback(async (enabled: boolean) => {
    const previous = keepScreenAwakeDuringTrip;
    setKeepScreenAwakeState(enabled);
    setError(null);
    try {
      await tripSettingsRepository.save({ keepScreenAwakeDuringTrip: enabled });
    } catch {
      setKeepScreenAwakeState(previous);
      setError("Не удалось сохранить настройку. Попробуйте ещё раз.");
    }
  }, [keepScreenAwakeDuringTrip]);

  return {
    keepScreenAwakeDuringTrip,
    loaded,
    error,
    setKeepScreenAwakeDuringTrip,
  };
}
