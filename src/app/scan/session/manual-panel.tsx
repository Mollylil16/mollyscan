"use client";

import { useState } from "react";
import { Keyboard } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Codes ticket : base32 Crockford (sans I, L, O, U). On corrige les confusions fréquentes. */
function cleanTicketCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .slice(0, 10);
}

export function ManualPanel({ onSubmit, busy }: { onSubmit: (code: string) => void; busy: boolean }) {
  const [code, setCode] = useState("");
  const ok = code.length === 10;
  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-6">
      <div className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-accent">
        <Keyboard className="size-6" aria-hidden />
      </div>
      <h2 className="mt-4 font-display text-xl font-bold">Saisir le code du ticket</h2>
      <p className="mt-1 text-muted">QR abîmé ou illisible ? Tapez les 10 caractères imprimés sous le QR.</p>
      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !busy) {
            onSubmit(code);
            setCode("");
          }
        }}
      >
        <label htmlFor="ticket-code" className="sr-only">
          Code du ticket
        </label>
        <input
          id="ticket-code"
          value={code}
          onChange={(e) => setCode(cleanTicketCode(e.target.value))}
          placeholder="K7P9Q2XMAB"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          className="w-full rounded-3xl border-2 border-line-strong bg-surface-2 px-4 py-5 text-center font-mono text-[30px] font-bold tracking-[0.14em] text-fg placeholder:text-subtle/40 focus:border-accent focus:outline-none"
        />
        <p className="mt-2 text-center text-sm text-subtle tabular" aria-live="polite">
          {code.length} / 10
        </p>
        <Button type="submit" size="xl" block className="mt-4" disabled={!ok} loading={busy}>
          Vérifier ce ticket
        </Button>
      </form>
    </div>
  );
}
