"use client";

import { Plus, Trash2 } from "lucide-react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import { MIN_DESTINATION_COUNT } from "@/domain/route/route.constants";
import type { RouteFormPoint } from "../route-planner.types";
import { AddressAutocomplete } from "./address-autocomplete";
import { StopDetailsEditor } from "./stop-details-editor";

type Props = {
  points: RouteFormPoint[];
  fixedFinish: boolean;
  maximum: number;
  onChange: (id: string, value: string) => void;
  onSelect: (id: string, result: AddressSuggestion) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onUpdateOptions: (id: string, values: Partial<RouteFormPoint>) => void;
};

export function AddressList({ points, fixedFinish, maximum, onChange, onSelect, onAdd, onRemove, onUpdateOptions }: Props) {
  return (
    <div className="stops-section">
      <div className="section-heading-row">
        <div>
          <h2>Точки для посещения</h2>
          <p>От {MIN_DESTINATION_COUNT} до {maximum} адресов</p>
        </div>
        <span className="counter">{points.length}/{maximum}</span>
      </div>
      <div
        className={`address-list${points.length >= 9 ? " is-compact" : ""}${points.length >= 10 ? " is-scrollable" : ""}`}
        data-address-count={points.length}
      >
        {points.map((point, index) => {
          const isFinish = fixedFinish && index === points.length - 1;
          return (
            <div className="address-entry" key={point.id}>
              <div className="address-row">
                <span className={`stop-index ${isFinish ? "finish" : ""}`}>{isFinish ? "F" : index + 1}</span>
                <AddressAutocomplete
                  id={`address-${point.id}`}
                  label={isFinish ? "Фиксированный финиш" : `Адрес ${index + 1}`}
                  value={point.inputValue}
                  selected={Boolean(point.coordinates)}
                  selectedOriginalAddress={point.originalAddress}
                  coordinates={point.coordinates}
                  onValueChange={(value) => onChange(point.id, value)}
                  onSelect={(result) => onSelect(point.id, result)}
                />
                <button
                  type="button"
                  className="icon-button remove-button"
                  onClick={() => onRemove(point.id)}
                  disabled={points.length <= MIN_DESTINATION_COUNT}
                  aria-label={`Удалить адрес ${index + 1}`}
                >
                  <Trash2 size={18} />
                </button>
              </div>
              <StopDetailsEditor point={point} index={index} maximumPosition={points.length} disabledLast={isFinish} onChange={(values) => onUpdateOptions(point.id, values)} />
            </div>
          );
        })}
      </div>
      <button type="button" className="add-button" onClick={onAdd} disabled={points.length >= maximum}>
        <Plus size={18} /> Добавить адрес
      </button>
    </div>
  );
}
