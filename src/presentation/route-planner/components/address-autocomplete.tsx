"use client";

import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, Check, Library, LoaderCircle, MapPin, Search } from "lucide-react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { GeoPoint } from "@/domain/route/route.types";
import { SavedAddressDialog } from "@/presentation/saved-addresses/saved-address-dialog";
import { searchAddresses } from "../services/route-planner-api";

type Props = {
  id: string;
  label: string;
  placeholder?: string;
  value: string;
  selected: boolean;
  selectedOriginalAddress?: string;
  coordinates?: GeoPoint | null;
  savedActions?: boolean;
  disabled?: boolean;
  onValueChange: (value: string) => void;
  onSelect: (result: AddressSuggestion) => void;
};

export function AddressAutocomplete({
  id,
  label,
  placeholder = "Начните вводить адрес",
  value,
  selected,
  selectedOriginalAddress,
  coordinates,
  savedActions = true,
  disabled,
  onValueChange,
  onSelect,
}: Props) {
  const [results, setResults] = useState<AddressSuggestion[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "empty" | "error">("idle");
  const [open, setOpen] = useState(false);
  const [savedDialogOpen, setSavedDialogOpen] = useState(false);
  const [quickSaveOpen, setQuickSaveOpen] = useState(false);
  const lastQuery = useRef("");

  useEffect(() => {
    const query = value.trim();
    if (selected || query.length < 3) return;
    if (query.toLocaleLowerCase("ru-RU") === lastQuery.current) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      setOpen(true);
      try {
        const data = await searchAddresses(query, controller.signal);
        lastQuery.current = query.toLocaleLowerCase("ru-RU");
        setResults(data);
        setStatus(data.length ? "idle" : "empty");
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setStatus("error");
        setResults([]);
      }
    }, 800);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selected, value]);

  return (
    <div className="field-group">
      <label htmlFor={id} className="field-label">{label}</label>
      <div className={`input-shell ${selected ? "is-selected" : ""}`}>
        <Search size={18} aria-hidden="true" />
        <input
          id={id}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(event) => {
            lastQuery.current = "";
            setResults([]);
            setStatus("idle");
            setOpen(false);
            onValueChange(event.target.value);
          }}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          aria-expanded={open}
          aria-controls={`${id}-results`}
          role="combobox"
        />
        {status === "loading" && <LoaderCircle className="spin" size={18} aria-label="Поиск" />}
        {selected && status !== "loading" && <Check className="selected-check" size={18} aria-label="Адрес выбран" />}
        {savedActions && <>{selected && coordinates && <button type="button" className="address-inline-action" title="Сохранить адрес" aria-label="Сохранить адрес" onClick={() => setQuickSaveOpen(true)}><BookmarkPlus size={16} /></button>}<button type="button" className="address-inline-action" title="Выбрать из сохранённых" aria-label="Выбрать из сохранённых" onClick={() => setSavedDialogOpen(true)}><Library size={16} /></button></>}
      </div>
      {selectedOriginalAddress && selectedOriginalAddress !== value && (
        <p className="selected-address-original">{selectedOriginalAddress}</p>
      )}
      {open && (
        <div id={`${id}-results`} className="suggestions" role="listbox">
          {results.map((result) => (
            <button
              type="button"
              role="option"
              aria-selected="false"
              key={result.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onSelect(result);
                setOpen(false);
              }}
            >
              <MapPin size={17} aria-hidden="true" />
              <span className="suggestion-copy">
                <strong>{result.displayName}</strong>
                {result.originalAddress && result.originalAddress !== result.displayName && (
                  <small>{result.originalAddress}</small>
                )}
              </span>
            </button>
          ))}
          {status === "empty" && <p>Адрес не найден. Уточните город или улицу.</p>}
          {status === "error" && <p>Не удалось выполнить поиск. Попробуйте позже.</p>}
        </div>
      )}
      {savedActions && savedDialogOpen && <SavedAddressDialog open onClose={() => setSavedDialogOpen(false)} onSelect={onSelect} />}
      {savedActions && quickSaveOpen && <SavedAddressDialog open onClose={() => setQuickSaveOpen(false)} onSelect={onSelect} selectAfterSave={false} initialSuggestion={coordinates ? { id: `selected:${id}`, displayName: value, originalAddress: selectedOriginalAddress ?? value, lat: coordinates.lat, lon: coordinates.lon, type: "selected-address" } : undefined} />}
    </div>
  );
}
