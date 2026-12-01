"use client";

import { Banknote, Radio, Wallet } from "lucide-react";
import type { EventStatsDTO } from "@/types/contracts";
import { useApi, useVisiblePolling } from "@/lib/client/hooks";
import { formatFCFA } from "@/lib/format";
import { Card, ColorDot, ErrorState, Skeleton } from "@/components/ui/misc";
import { AffluenceChart } from "./affluence-chart";

const nf = new Intl.NumberFormat("fr-FR");

function Kpi({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-2xl bg-surface-2 px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={`mt-0.5 font-display text-2xl font-extrabold tabular ${tone ?? ""}`}>{nf.format(value)}</p>
    </div>
  );
}

export function StatsPanel({ eventId }: { eventId: string }) {
  const { data: s, error, loading, reload } = useApi<EventStatsDTO>(`/api/events/${eventId}/stats`);
  useVisiblePolling(() => void reload(true), 10_000);

  if (loading && !s) {
    return (
      <div className="grid gap-4" aria-busy>
        <Skeleton className="h-40 rounded-3xl" />
        <Skeleton className="h-56 rounded-3xl" />
      </div>
    );
  }
  if (!s) return <ErrorState message={error?.message ?? "Statistiques indisponibles."} onRetry={() => reload()} />;

  const remaining = Math.max(0, s.totalIssued - s.totalScanned - s.totalVoided);
  const pct = s.totalIssued ? Math.round((s.totalScanned / s.totalIssued) * 100) : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Card className="lg:col-span-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-sm text-muted">
              <Radio className="size-4 text-ok" aria-hidden /> En direct · actualisé toutes les 10 s
            </p>
            <p className="mt-2 font-display text-5xl font-extrabold tabular">
              {nf.format(s.totalScanned)}
              <span className="text-2xl text-subtle"> / {nf.format(s.totalIssued)}</span>
            </p>
            <p className="text-muted">personnes entrées · {pct} %</p>
          </div>
          {error && <p className="text-sm text-warn">Dernière actualisation échouée, nouvel essai automatique.</p>}
        </div>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div className="h-full rounded-full bg-signature transition-[width] duration-700" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Émis" value={s.totalIssued} />
          <Kpi label="Scannés" value={s.totalScanned} tone="text-ok" />
          <Kpi label="Restent à entrer" value={remaining} />
          <Kpi label="Annulés" value={s.totalVoided} tone={s.totalVoided ? "text-warn" : ""} />
        </div>
      </Card>

      <Card>
        <h2 className="font-display text-lg font-bold">Par catégorie</h2>
        <ul className="mt-4 space-y-4">
          {s.byType.map((t) => {
            const r = t.issued ? t.scanned / t.issued : 0;
            return (
              <li key={t.ticketTypeId}>
                <div className="flex items-baseline justify-between gap-2 text-[15px]">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <ColorDot color={t.color} />
                    <span className="truncate">{t.name}</span>
                  </span>
                  <span className="shrink-0 tabular">
                    <strong>{nf.format(t.scanned)}</strong> <span className="text-subtle">/ {nf.format(t.issued)}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                  <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${r * 100}%`, background: t.color }} />
                </div>
                {(t.resold > 0 || t.voided > 0) && (
                  <p className="mt-1 text-xs text-subtle">
                    {t.resold > 0 && `${nf.format(t.resold)} vendus sur place`}
                    {t.resold > 0 && t.voided > 0 && " · "}
                    {t.voided > 0 && `${nf.format(t.voided)} annulés`}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <h2 className="font-display text-lg font-bold">Affluence par quart d&apos;heure</h2>
        <div className="mt-4">
          <AffluenceChart data={s.entriesTimeline} />
        </div>
      </Card>

      <Card>
        <h2 className="font-display text-lg font-bold">Revente sur place</h2>
        <p className="mt-1 text-sm text-muted">{nf.format(s.resaleCount)} ticket{s.resaleCount > 1 ? "s" : ""} vendu{s.resaleCount > 1 ? "s" : ""}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-surface-2 px-4 py-3">
            <dt className="flex items-center gap-1.5 text-[13px] text-muted">
              <Wallet className="size-4" aria-hidden /> Wave
            </dt>
            <dd className="mt-0.5 font-semibold tabular">{formatFCFA(s.resaleRevenue.wave)}</dd>
          </div>
          <div className="rounded-2xl bg-surface-2 px-4 py-3">
            <dt className="flex items-center gap-1.5 text-[13px] text-muted">
              <Banknote className="size-4" aria-hidden /> Espèces
            </dt>
            <dd className="mt-0.5 font-semibold tabular">{formatFCFA(s.resaleRevenue.cash)}</dd>
          </div>
          <div className="col-span-2 rounded-2xl bg-surface-2 px-4 py-3">
            <dt className="text-[13px] text-muted">Total encaissé</dt>
            <dd className="mt-0.5 font-display text-2xl font-extrabold tabular">{formatFCFA(s.resaleRevenue.total)}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <h2 className="font-display text-lg font-bold">Par contrôleur</h2>
        <p className="mt-1 text-sm text-muted">Pour réconcilier la caisse de chacun.</p>
        {s.byScanner.length === 0 ? (
          <p className="mt-4 text-sm text-subtle">Aucun contrôleur actif pour l&apos;instant.</p>
        ) : (
          <div className="-mx-1 mt-3 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="text-subtle">
                <tr>
                  <th className="px-1 py-2 font-medium">Contrôleur</th>
                  <th className="px-1 py-2 text-right font-medium">Scans</th>
                  <th className="px-1 py-2 text-right font-medium">Ventes</th>
                  <th className="px-1 py-2 text-right font-medium">Espèces</th>
                  <th className="px-1 py-2 text-right font-medium">Wave</th>
                </tr>
              </thead>
              <tbody>
                {s.byScanner.map((b) => (
                  <tr key={b.scannerId} className="border-t border-line">
                    <td className="max-w-[140px] truncate px-1 py-2.5 font-medium">{b.label}</td>
                    <td className="px-1 py-2.5 text-right tabular">{nf.format(b.scans)}</td>
                    <td className="px-1 py-2.5 text-right tabular">{nf.format(b.sales)}</td>
                    <td className="px-1 py-2.5 text-right tabular">{formatFCFA(b.cash)}</td>
                    <td className="px-1 py-2.5 text-right tabular">{formatFCFA(b.wave)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
