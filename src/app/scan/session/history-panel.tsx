"use client";

import { RefreshCw } from "lucide-react";
import type { ScanLogDTO, ScanResultCode } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { formatSerial, formatTime } from "@/lib/format";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { IconButton } from "@/components/ui/button";

export const RESULT_LABEL: Record<ScanResultCode, { label: string; color: string }> = {
  ok: { label: "Valide", color: "#3DDC84" },
  already_used: { label: "Déjà utilisé", color: "#FF6B7A" },
  invalid: { label: "Invalide", color: "#FF6B7A" },
  wrong_event: { label: "Autre événement", color: "#FFB547" },
  void: { label: "Annulé", color: "#FFB547" },
};

export function HistoryPanel() {
  const { data, error, loading, reload } = useApi<{ items: ScanLogDTO[] }>("/api/scanner/history?limit=50");
  const items = data?.items ?? [];
  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold">Mes derniers scans</h2>
        <IconButton label="Actualiser" onClick={() => reload(true)}>
          <RefreshCw className="size-5" aria-hidden />
        </IconButton>
      </div>
      {loading && !data ? (
        <div className="mt-4 space-y-2" aria-busy>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : error && !data ? (
        <ErrorState className="mt-4" message={error.message} onRetry={() => reload()} />
      ) : items.length === 0 ? (
        <p className="mt-10 text-center text-muted">Aucun scan pour l&apos;instant.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
          {items.map((it) => {
            const r = RESULT_LABEL[it.result];
            return (
              <li key={it.id} className="flex items-center gap-3 px-4 py-3">
                <span className="size-3 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-semibold" style={{ color: r.color }}>
                    {r.label}
                    {it.source === "manual" && (
                      <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">manuel</span>
                    )}
                  </p>
                  <p className="truncate text-sm text-muted">
                    {it.ticket ? `${it.ticket.typeName} · ${formatSerial(it.ticket.serial)} · ${it.ticket.code}` : "QR non reconnu"}
                  </p>
                </div>
                <time className="shrink-0 font-mono text-sm text-muted tabular" dateTime={it.createdAt}>
                  {formatTime(it.createdAt)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
