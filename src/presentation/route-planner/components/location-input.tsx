"use client";

import { LocateFixed, LoaderCircle } from "lucide-react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { RouteFormPoint } from "../route-planner.types";
import { AddressAutocomplete } from "./address-autocomplete";

type Props = {
  point: RouteFormPoint;
  locating: boolean;
  onChange: (value: string) => void;
  onSelect: (result: AddressSuggestion) => void;
  onLocate: () => void;
};

export function LocationInput({ point, locating, onChange, onSelect, onLocate }: Props) {
  return (
    <div className="location-row">
      <AddressAutocomplete
        id="start-address"
        label="Стартовая точка"
        placeholder="Откуда начинаем?"
        value={point.inputValue}
        selected={Boolean(point.coordinates)}
        selectedOriginalAddress={point.originalAddress}
        coordinates={point.coordinates}
        onValueChange={onChange}
        onSelect={onSelect}
      />
      <button className="secondary-button locate-button" type="button" onClick={onLocate} disabled={locating}>
        {locating ? <LoaderCircle className="spin" size={18} /> : <LocateFixed size={18} />}
        {locating ? "Определяем…" : "Мое местоположение"}
      </button>
    </div>
  );
}
