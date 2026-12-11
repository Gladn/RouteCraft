"use client";

import { BatteryMedium, MonitorCheck, MonitorOff, Settings2 } from "lucide-react";
import type { PreTripSettingsController } from "../hooks/use-pre-trip-settings";

export function PreTripSettings({ control }: { control: PreTripSettingsController }) {
  const enabled = control.keepScreenAwakeDuringTrip;

  return (
    <section className="pre-trip-settings" aria-label="Настройки перед поездкой">
      <div className="pre-trip-settings-heading">
        <span><Settings2 aria-hidden="true" /></span>
        <div>
          <h3>Перед поездкой</h3>
          <p>Настройки применятся после запуска маршрута</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Не выключать экран во время поездки"
        disabled={!control.loaded}
        onClick={() => void control.setKeepScreenAwakeDuringTrip(!enabled)}
      >
        {enabled ? <MonitorCheck aria-hidden="true" /> : <MonitorOff aria-hidden="true" />}
        <span>
          <strong>Не выключать экран</strong>
          <small>{enabled ? "Экран не погаснет во время поездки" : "Экран будет гаснуть как обычно"}</small>
        </span>
        <i aria-hidden="true" />
      </button>
      <p className="pre-trip-settings-note"><BatteryMedium aria-hidden="true" /> Экран и GPS могут увеличить расход заряда.</p>
      {control.error && <p className="pre-trip-settings-error" role="alert">{control.error}</p>}
    </section>
  );
}
