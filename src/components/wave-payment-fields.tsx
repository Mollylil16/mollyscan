"use client";

import { Link2, Smartphone } from "lucide-react";
import { formatLocalPhone, WAVE_PAY_LINK_RE } from "@/lib/format";
import { TextField } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";

export type WaveMode = "link" | "number";

/** Même nettoyage que le serveur : sans espaces, sans paramètres (?amount=…) ni ancre. */
export function cleanPayLink(v: string): string {
  return v.replace(/\s+/g, "").split(/[?#]/)[0];
}

export function payLinkError(v: string): string | null {
  const c = cleanPayLink(v);
  if (!c) return "Collez votre lien de paiement Wave Business.";
  if (c.length > 300 || !WAVE_PAY_LINK_RE.test(c)) return "Le lien doit commencer par https://pay.wave.com/";
  return null;
}

export function waveNumberError(v: string): string | null {
  return /^\d{8,15}$/.test(v) ? null : "Numéro Wave à 10 chiffres, par exemple 07 05 01 95 09.";
}

/** Choix du moyen d'encaissement Wave : lien Wave Business (montant pré-rempli) ou numéro. */
export function WavePaymentFields({
  mode,
  onMode,
  link,
  onLink,
  number,
  onNumber,
  showErrors,
}: {
  mode: WaveMode;
  onMode: (m: WaveMode) => void;
  link: string;
  onLink: (v: string) => void;
  number: string;
  onNumber: (v: string) => void;
  /** afficher les erreurs même si le champ est vide (après tentative d'envoi) */
  showErrors?: boolean;
}) {
  const linkErr = link || showErrors ? payLinkError(link) : null;
  const numErr = number || showErrors ? waveNumberError(number) : null;
  const options = [
    { v: "link" as const, icon: Link2, title: "J'ai un lien de paiement Wave Business", sub: "Le montant est pré-rempli pour l'acheteur" },
    { v: "number" as const, icon: Smartphone, title: "J'utilise un numéro Wave", sub: "L'acheteur saisit le montant lui-même" },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Encaissement Wave">
        {options.map((o) => {
          const on = mode === o.v;
          return (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onMode(o.v)}
              className={cn(
                "flex min-h-16 items-start gap-2 rounded-2xl border-2 px-3 py-2.5 text-left transition-colors",
                on ? "border-accent bg-[rgb(124_92_255/0.14)]" : "border-line-strong hover:bg-surface-3",
              )}
            >
              <o.icon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <span className="block text-sm font-bold">{o.title}</span>
                <span className="block text-xs text-muted">{o.sub}</span>
              </span>
            </button>
          );
        })}
      </div>
      {mode === "link" ? (
        <TextField
          label="Lien de paiement Wave Business"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://pay.wave.com/m/…"
          value={link}
          onChange={(e) => onLink(e.target.value)}
          error={linkErr}
          hint="Dans l'appli Wave Business : « Recevoir un paiement » ou « Lien de paiement », puis copiez le lien."
        />
      ) : (
        <TextField
          label="Numéro Wave qui reçoit les paiements"
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          placeholder="07 05 01 95 09"
          value={formatLocalPhone(number)}
          onChange={(e) => onNumber(e.target.value.replace(/\D/g, "").slice(0, 15))}
          error={numErr}
        />
      )}
    </div>
  );
}
