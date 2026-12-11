"use client";

import { BookmarkPlus, Check, LoaderCircle, Pencil, Search, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { AddressSuggestion } from "@/application/models/geocoding.models";
import type { SavedAddress } from "@/domain/address/saved-address";
import { AddressAutocomplete } from "@/presentation/route-planner/components/address-autocomplete";
import { savedAddressToSuggestion, useSavedAddresses } from "./saved-address-provider";
import {
  ConfirmationDialog,
  useConfirmationDialog,
} from "@/presentation/shared/confirmation-dialog";

export function SavedAddressDialog({ open, onClose, onSelect, initialSuggestion, selectAfterSave = true }: {
  open: boolean;
  onClose: () => void;
  onSelect: (suggestion: AddressSuggestion) => void;
  initialSuggestion?: AddressSuggestion;
  selectAfterSave?: boolean;
}) {
  const saved = useSavedAddresses();
  const confirmation = useConfirmationDialog();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<SavedAddress | null>(null);
  const [formOpen, setFormOpen] = useState(Boolean(initialSuggestion));
  const [name, setName] = useState("");
  const [query, setQuery] = useState(initialSuggestion?.displayName ?? "");
  const [selected, setSelected] = useState<AddressSuggestion | null>(initialSuggestion ?? null);
  const [duplicate, setDuplicate] = useState<SavedAddress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const filtered = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase("ru-RU");
    return normalized ? saved.addresses.filter((item) => item.name.toLocaleLowerCase("ru-RU").includes(normalized) || item.address.toLocaleLowerCase("ru-RU").includes(normalized)) : saved.addresses;
  }, [saved.addresses, search]);

  if (!open) return null;

  const beginEdit = (address: SavedAddress) => {
    const suggestion = savedAddressToSuggestion(address);
    setEditing(address); setName(address.name); setQuery(address.address); setSelected(suggestion); setFormOpen(true); setDuplicate(null); setError(null);
  };
  const closeForm = () => {
    setEditing(null); setName(""); setQuery(""); setSelected(null); setDuplicate(null); setError(null); setFormOpen(false);
  };
  const persist = async (force = false) => {
    if (!name.trim() || !selected) { setError("Укажите название и выберите адрес из подсказок."); return; }
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      let result = await saved.save(name, selected, force, editing ?? undefined);
      if (result.duplicate && !force) {
        setDuplicate(result.duplicate);
        const saveSeparately = await confirmation.request({
          title: "Этот адрес уже сохранён",
          description: `Он уже есть в избранном как «${result.duplicate.name}». Можно оставить существующую запись или сохранить ещё одну с новым названием.`,
          confirmLabel: "Сохранить отдельно",
          cancelLabel: "Вернуться",
          tone: "primary",
        });
        if (!saveSeparately) return;
        result = await saved.save(name, selected, true, editing ?? undefined);
      }
      if (result.saved) {
        if (selectAfterSave) onSelect(savedAddressToSuggestion(result.saved));
        onClose();
      }
    } catch (reason) {
      console.error(JSON.stringify({ event: "saved_address_save_failed", message: String(reason) }));
      setError("Не удалось сохранить адрес на этом устройстве. Проверьте доступ к хранилищу и свободное место, затем повторите попытку.");
    } finally {
      setSaving(false);
    }
  };
  const deleteSavedAddress = async (address: SavedAddress) => {
    if (!await confirmation.request({
      title: "Удалить сохранённый адрес?",
      description: `«${address.name}» будет удалён только с этого устройства. Маршруты в истории не изменятся.`,
      confirmLabel: "Удалить адрес",
      cancelLabel: "Оставить адрес",
    })) return;
    await saved.remove(address.id);
  };

  return (
    <div className="saved-address-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="saved-address-dialog" role="dialog" aria-modal="true" aria-label="Сохранённые адреса">
        <header><div><strong>Избранные адреса</strong><small>Хранятся только на этом устройстве</small></div><button type="button" onClick={onClose} aria-label="Закрыть"><X size={19} /></button></header>
        {formOpen ? (
          <div className="saved-address-form">
            <label>Название адреса<input value={name} maxLength={120} placeholder="Например, ИП Садыков" onChange={(event) => setName(event.target.value)} /></label>
            <AddressAutocomplete id="saved-address-geocode" label="Адрес" value={query} selected={Boolean(selected)} selectedOriginalAddress={selected?.originalAddress} coordinates={selected ? { lat: selected.lat, lon: selected.lon } : null} savedActions={false} onValueChange={(value) => { setQuery(value); setSelected(null); setDuplicate(null); }} onSelect={(suggestion) => { setQuery(suggestion.displayName); setSelected(suggestion); }} />
            {duplicate && <div className="saved-address-duplicate" role="status"><p>Этот адрес уже сохранён как «{duplicate.name}».</p><button type="button" disabled={saving} onClick={() => { onSelect(savedAddressToSuggestion(duplicate)); void saved.markUsed(duplicate); onClose(); }}>Использовать существующий</button><button type="button" disabled={saving} onClick={() => void persist(true)}>Сохранить отдельно</button></div>}
            {error && <p className="saved-address-error" role="alert">{error}</p>}
            <div className="saved-address-form-actions"><button type="button" disabled={saving} onClick={closeForm}>Назад</button><button type="button" className="primary" disabled={saving} onClick={() => void persist()}>{saving ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} {saving ? "Сохраняем…" : editing ? "Сохранить изменения" : "Сохранить"}</button></div>
          </div>
        ) : (
          <><div className="saved-address-search"><Search size={17} /><input value={search} placeholder="Поиск по названию или адресу" onChange={(event) => setSearch(event.target.value)} /></div><button type="button" className="saved-address-add" onClick={() => setFormOpen(true)}><BookmarkPlus size={17} /> Добавить сохранённый адрес</button><div className="saved-address-list">
            {!filtered.length && <p>{saved.loading ? "Загружаем адреса…" : "Сохранённых адресов пока нет."}</p>}
            {filtered.map((address) => <article key={address.id}><button type="button" className="saved-address-use" onClick={() => { onSelect(savedAddressToSuggestion(address)); void saved.markUsed(address); onClose(); }}><strong>{address.name}</strong><span>{address.address}</span></button><button type="button" onClick={() => beginEdit(address)} aria-label={`Изменить ${address.name}`}><Pencil size={15} /></button><button type="button" className="danger" onClick={() => void deleteSavedAddress(address)} aria-label={`Удалить ${address.name}`}><Trash2 size={15} /></button></article>)}
          </div></>
        )}
      </section>
      <ConfirmationDialog controller={confirmation} />
    </div>
  );
}
