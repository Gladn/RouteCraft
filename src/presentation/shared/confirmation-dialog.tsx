"use client";

import { AlertTriangle, CheckCircle2, LoaderCircle, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export type ConfirmationOptions = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  cancelAction?: () => void;
  tone?: "danger" | "primary";
};

export type ConfirmationController = {
  request(options: ConfirmationOptions): Promise<boolean>;
  options: ConfirmationOptions | null;
  settle(value: boolean): void;
};

export function useConfirmationDialog(): ConfirmationController {
  const [options, setOptions] = useState<ConfirmationOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  }, []);

  const request = useCallback((nextOptions: ConfirmationOptions) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setOptions(nextOptions);
  }), []);

  useEffect(() => () => {
    resolver.current?.(false);
    resolver.current = null;
  }, []);

  return { request, options, settle };
}

export function ConfirmationDialog({ controller, busy = false }: {
  controller: ConfirmationController;
  busy?: boolean;
}) {
  const { options, settle } = controller;

  useEffect(() => {
    if (!options) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) settle(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [busy, options, settle]);

  if (!options) return null;
  const danger = options.tone !== "primary";

  return (
    <div
      className="app-confirmation-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && !busy && settle(false)}
    >
      <section
        className={`app-confirmation-dialog ${danger ? "danger" : "primary"}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-confirmation-title"
        aria-describedby="app-confirmation-description"
      >
        <button
          type="button"
          className="app-confirmation-close"
          aria-label="Закрыть подтверждение"
          disabled={busy}
          onClick={() => settle(false)}
        ><X /></button>
        <span className="app-confirmation-icon">
          {danger ? <AlertTriangle /> : <CheckCircle2 />}
        </span>
        <div>
          <h2 id="app-confirmation-title">{options.title}</h2>
          <p id="app-confirmation-description">{options.description}</p>
        </div>
        <div className="app-confirmation-actions">
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={() => {
              options.cancelAction?.();
              settle(false);
            }}
          >
            {options.cancelLabel ?? "Отмена"}
          </button>
          <button
            type="button"
            className={danger ? "danger" : "primary"}
            disabled={busy}
            onClick={() => settle(true)}
          >
            {busy && <LoaderCircle className="spin" />}
            {options.confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
