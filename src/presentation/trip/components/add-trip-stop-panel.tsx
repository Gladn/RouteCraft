"use client";

import { MapPinPlus, X } from "lucide-react";
import { useState } from "react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { TripStop } from "@/domain/trip/types";
import { AddressAutocomplete } from "@/presentation/route-planner/components/address-autocomplete";

export function AddTripStopPanel({
  open,
  editingStop,
  busy,
  onClose,
  onAdd,
  onUpdate,
}: {
  open: boolean;
  editingStop: TripStop | null;
  busy: boolean;
  onClose: () => void;
  onAdd: (address: AddressSuggestion, reroute: boolean) => Promise<void>;
  onUpdate: (stopId: string, address: AddressSuggestion, reroute: boolean) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<AddressSuggestion | null>(null);

  if (!open) return null;
  const save = async (reroute: boolean) => {
    if (!selected) return;
    if (editingStop) await onUpdate(editingStop.id, selected, reroute);
    else await onAdd(selected, reroute);
    onClose();
  };

  return (
    <section className="add-trip-stop-panel" aria-label={editingStop ? "Изменение остановки" : "Добавление остановки"}>
      <div className="add-trip-stop-heading">
        <div>
          <span><MapPinPlus size={17} /> {editingStop ? "Изменить остановку" : "Новая остановка"}</span>
          {editingStop && <small>{editingStop.displayName}</small>}
        </div>
        <button type="button" onClick={onClose} aria-label="Закрыть"><X size={19} /></button>
      </div>
      <AddressAutocomplete
        id="trip-stop-address"
        label={editingStop ? "Выберите новый адрес" : "Адрес остановки"}
        value={query}
        selected={Boolean(selected)}
        coordinates={selected ? { lat: selected.lat, lon: selected.lon } : null}
        disabled={busy}
        onValueChange={(value) => {
          setQuery(value);
          setSelected(null);
        }}
        onSelect={(address) => {
          setQuery(address.displayName);
          setSelected(address);
        }}
      />
      {selected && (
        <div className="add-stop-options">
          <p>Как сохранить остановку?</p>
          <button type="button" disabled={busy} onClick={() => void save(false)}>
            {editingStop ? "Сохранить текущий порядок" : "Добавить без изменения порядка"}
          </button>
          <button className="recommended" type="button" disabled={busy} onClick={() => void save(true)}>
            {editingStop ? "Сохранить и перестроить" : "Добавить и перестроить остаток"}
          </button>
        </div>
      )}
    </section>
  );
}
