"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, KeyRound, ScanLine } from "lucide-react";
import { m } from "motion/react";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import type { ScannerLoginInput, ScannerSessionDTO } from "@/types/contracts";

/** « ab12cd34 » → « AB12-CD34 » (8 caractères utiles max) */
export function formatAccessCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function ScannerLogin() {
  const router = useRouter();
  const params = useSearchParams();
  const expired = params.get("expire") === "1";
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [existing, setExisting] = useState<ScannerSessionDTO | null>(null);

  // Session déjà ouverte sur ce téléphone ? On propose de la reprendre.
  useEffect(() => {
    let alive = true;
    api<ScannerSessionDTO>("/api/scanner/me", { timeoutMs: 8000 })
      .then((s) => alive && setExisting(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const complete = code.replace("-", "").length === 8;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!complete) {
      setError("Le code compte 8 caractères, au format XXXX-XXXX.");
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const body: ScannerLoginInput = { accessCode: code };
      await api<ScannerSessionDTO>("/api/scanner/login", { body, timeoutMs: 15000 });
      router.replace("/scan/session");
    } catch (err) {
      setLoading(false);
      if (err instanceof ApiClientError) {
        if (err.status === 429) setError("Trop de tentatives. Patientez quelques minutes avant de réessayer.");
        else if (err.status === 401 || err.status === 404 || err.status === 403)
          setError("Code inconnu ou désactivé. Vérifiez-le auprès de l'organisateur.");
        else setError(err.message);
      } else setError(errorMessage(err));
      inputRef.current?.select();
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <header className="relative z-10 flex items-center justify-between px-4 py-3">
        <Logo />
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-16">
        <m.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <div className="inline-flex size-14 items-center justify-center rounded-2xl bg-surface-2 text-accent">
            <ScanLine className="size-7" aria-hidden />
          </div>
          <h1 className="mt-5 font-display text-3xl font-bold tracking-tight">Contrôle des entrées</h1>
          <p className="mt-2 text-muted">Entrez le code d&apos;accès donné par l&apos;organisateur.</p>

          {expired && (
            <p className="mt-5 rounded-2xl bg-[rgb(255_181_71/0.14)] px-4 py-3 text-[15px] font-medium text-warn" role="status">
              Accès révoqué ou session expirée. Reconnectez-vous avec le code donné par l&apos;organisateur.
            </p>
          )}

          {existing && (
            <button
              type="button"
              onClick={() => router.push("/scan/session")}
              className="mt-6 flex w-full items-center gap-3 rounded-3xl border border-line-strong bg-surface p-4 text-left hover:bg-surface-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-muted">Reprendre la session</span>
                <span className="block truncate font-semibold">
                  {existing.scanner.label} · {existing.event.name}
                </span>
              </span>
              <ArrowRight className="size-5 shrink-0 text-accent" aria-hidden />
            </button>
          )}

          <form onSubmit={submit} className="mt-8" noValidate>
            <label htmlFor="access-code" className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="size-4 text-muted" aria-hidden />
              Code d&apos;accès
            </label>
            <input
              ref={inputRef}
              id="access-code"
              value={code}
              onChange={(e) => {
                setCode(formatAccessCode(e.target.value));
                setError(null);
              }}
              placeholder="XXXX-XXXX"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="one-time-code"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              maxLength={9}
              aria-invalid={!!error}
              aria-describedby={error ? "code-err" : undefined}
              className="mt-2 w-full rounded-3xl border-2 border-line-strong bg-surface-2 px-4 py-5 text-center font-mono text-[34px] font-bold tracking-[0.18em] text-fg placeholder:text-subtle/40 focus:border-accent focus:outline-none aria-[invalid=true]:border-danger sm:text-[40px]"
            />
            {error && (
              <p id="code-err" role="alert" className="mt-3 text-[15px] font-medium text-danger">
                {error}
              </p>
            )}
            <Button type="submit" size="xl" block className="mt-6" loading={loading} disabled={!complete && !loading}>
              Commencer à scanner
            </Button>
          </form>
        </m.div>
      </main>
    </div>
  );
}
