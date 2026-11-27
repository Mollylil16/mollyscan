"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "./button";
import { cn } from "./cn";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  /** empêche la fermeture par Échap / clic extérieur (ex. code affiché une seule fois) */
  dismissible?: boolean;
  className?: string;
};

/**
 * Dialogue modal basé sur <dialog> natif : piège de focus, Échap, couche supérieure
 * et inertie du reste de la page fournis par le navigateur.
 */
export function Dialog({ open, onClose, title, description, children, dismissible = true, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    return () => {
      // page masquée (navigation conservée par Activity) : on referme proprement
      if (d.open) d.close();
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ms-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div
          className={cn(
            "relative max-h-[calc(100dvh-32px)] overflow-y-auto rounded-3xl border border-line-strong bg-surface p-6 shadow-[var(--shadow-lg)]",
            className,
          )}
        >
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              className="absolute right-3 top-3 inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
              aria-label="Fermer"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
          <h2 id={titleId} className="pr-10 font-display text-xl font-bold leading-tight">
            {title}
          </h2>
          {description && <div className="mt-2 text-[15px] leading-relaxed text-muted">{description}</div>}
          {children && <div className="mt-5">{children}</div>}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  tone = "danger",
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  loading?: boolean;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description} dismissible={!loading}>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          Annuler
        </Button>
        <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
