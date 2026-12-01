"use client";

import { useState } from "react";
import { Ban, FileDown, RefreshCw } from "lucide-react";
import type { SaleDTO, ScanLogDTO, ScanResultCode } from "@/types/contracts";
import { api, ApiClientError, downloadFile, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/hooks";
import { formatFCFA, formatSerial, formatTime } from "@/lib/format";
import { Button, IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, inputClass } from "@/components/ui/field";
import { Card, ErrorState, Skeleton } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";

const RESULTS: { value: "" | ScanResultCode; label: string; dot?: string }[] = [
  { value: "", label: "Tous" },
  { value: "ok", label: "Valides", dot: "#3DDC84" },
  { value: "already_used", label: "Déjà utilisés", dot: "#FF6B7A" },
  { value: "invalid", label: "Invalides", dot: "#FF6B7A" },
  { value: "wrong_event", label: "Autre événement", dot: "#FFB547" },
  { value: "void", label: "Annulés", dot: "#FFB547" },
];
const LABEL = Object.fromEntries(RESULTS.map((r) => [r.value, r])) as Record<string, (typeof RESULTS)[number]>;
const SINGULAR: Record<ScanResultCode, string> = {
  ok: "Entrée valide",
  already_used: "Déjà utilisé",
  invalid: "Invalide",
  wrong_event: "Autre événement",
  void: "Ticket annulé",
};

function ScansLog({ eventId }: { eventId: string }) {
  const [filter, setFilter] = useState<"" | ScanResultCode>("");
  const q = filter ? `?result=${filter}` : "";
  const first = useApi<{ items: ScanLogDTO[]; nextCursor: string | null }>(`/api/events/${eventId}/scans${q}`);
  const [more, setMore] = useState<{ key: string; items: ScanLogDTO[]; cursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const toast = useToast();

  const extra = more?.key === q ? more : null;
  const items = [...(first.data?.items ?? []), ...(extra?.items ?? [])];
  const cursor = extra ? extra.cursor : (first.data?.nextCursor ?? null);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const sep = q ? "&" : "?";
      const res = await api<{ items: ScanLogDTO[]; nextCursor: string | null }>(`/api/events/${eventId}/scans${q}${sep}cursor=${encodeURIComponent(cursor)}`);
      setMore({ key: q, items: [...(extra?.items ?? []), ...res.items], cursor: res.nextCursor });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">Historique des scans</h2>
        <IconButton
          label="Actualiser"
          onClick={() => {
            setMore(null);
            void first.reload(true);
          }}
        >
          <RefreshCw className="size-5" aria-hidden />
        </IconButton>
      </div>
      <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Filtrer par résultat">
        {RESULTS.map((r) => (
          <button
            key={r.value}
            type="button"
            role="radio"
            aria-checked={filter === r.value}
            onClick={() => setFilter(r.value)}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold",
              filter === r.value ? "border-transparent bg-cta text-cta-fg" : "border-line-strong text-muted hover:text-fg",
            )}
          >
            {r.dot && <span className="size-2.5 rounded-full" style={{ background: r.dot }} aria-hidden />}
            {r.label}
          </button>
        ))}
      </div>
      {first.loading && !first.data ? (
        <div className="mt-4 space-y-2" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 rounded-2xl" />
          ))}
        </div>
      ) : first.error && !first.data ? (
        <ErrorState className="mt-4" message={first.error.message} onRetry={() => first.reload()} />
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">Aucun scan {filter ? "pour ce filtre" : "pour l'instant"}.</p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-line">
            {items.map((it) => {
              const r = LABEL[it.result];
              return (
                <li key={it.id} className="flex items-center gap-3 py-3">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: r?.dot }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[15px] font-semibold">
                      {SINGULAR[it.result] ?? it.result}
                      {it.source === "manual" && (
                        <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">manuel</span>
                      )}
                    </p>
                    <p className="truncate text-sm text-muted">
                      {it.ticket ? `${it.ticket.typeName} · ${formatSerial(it.ticket.serial)} · ${it.ticket.code}` : "QR non reconnu"} · {it.scannerLabel}
                    </p>
                  </div>
                  <time className="shrink-0 font-mono text-sm text-muted tabular" dateTime={it.createdAt}>
                    {formatTime(it.createdAt)}
                  </time>
                </li>
              );
            })}
          </ul>
          {cursor && (
            <Button variant="secondary" block className="mt-3" onClick={loadMore} loading={loadingMore}>
              Charger plus
            </Button>
          )}
        </>
      )}
    </Card>
  );
}

function SalesLog({ eventId }: { eventId: string }) {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ items: SaleDTO[] }>(`/api/events/${eventId}/sales`);
  const [exporting, setExporting] = useState(false);
  const items = data?.items ?? [];
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">Ventes sur place</h2>
        <IconButton label="Actualiser les ventes" onClick={() => reload(true)}>
          <RefreshCw className="size-5" aria-hidden />
        </IconButton>
      </div>
      <Button
        variant="secondary"
        block
        className="mt-3"
        loading={exporting}
        onClick={async () => {
          setExporting(true);
          try {
            await downloadFile(`/api/events/${eventId}/sales.csv`, "ventes.csv");
          } catch (e) {
            toast.error(errorMessage(e));
          } finally {
            setExporting(false);
          }
        }}
      >
        <FileDown className="size-5" aria-hidden />
        Exporter les ventes (CSV)
      </Button>
      <p className="mt-2 text-xs text-subtle">À rapprocher du relevé Wave Business (références Wave normalisées).</p>
      {loading && !data ? (
        <Skeleton className="mt-4 h-24 rounded-2xl" />
      ) : error && !data ? (
        <ErrorState className="mt-4" message={error.message} onRetry={() => reload()} />
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">Aucune vente pour l&apos;instant.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {items.map((s) => (
            <li key={s.id} className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">
                  {s.typeName} · {formatFCFA(s.amount)}
                </p>
                <p className="truncate text-sm text-muted">
                  {s.paymentMethod === "wave" ? `Wave${s.paymentRef ? ` · réf. ${s.paymentRef}` : ""}` : "Espèces"} · {s.scannerLabel}
                </p>
                <p className="truncate text-sm text-subtle">
                  {s.buyerName ? `${s.buyerName} · ` : ""}+{s.buyerPhone} · {s.ticketCode}
                </p>
              </div>
              <time className="shrink-0 font-mono text-sm text-muted tabular" dateTime={s.createdAt}>
                {formatTime(s.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function VoidTicket({ eventId }: { eventId: string }) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function doVoid() {
    setBusy(true);
    try {
      await api(`/api/events/${eventId}/tickets/${encodeURIComponent(code)}/void`, { method: "POST", body: {} });
      toast.success(`Ticket ${code} annulé : il sera refusé à l'entrée.`);
      setCode("");
      setConfirm(false);
    } catch (e) {
      setConfirm(false);
      setErr(e instanceof ApiClientError && e.status === 404 ? "Aucun ticket avec ce code pour cet événement." : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <Ban className="size-5" aria-hidden /> Annuler un ticket
      </h2>
      <p className="mt-1 text-sm text-muted">Ticket perdu ou volé ? Annulez-le : il sera refusé au portail.</p>
      <form
        className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setErr(null);
          if (code.length !== 10) return setErr("Le code compte 10 caractères (imprimé sous le QR).");
          setConfirm(true);
        }}
      >
        <Field label="Code du ticket" error={err} className="flex-1">
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 10))}
              placeholder="K7P9Q2XMAB"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className={cn(inputClass, "font-mono tracking-widest")}
            />
          )}
        </Field>
        <Button type="submit" variant="danger" size="lg">
          Annuler ce ticket
        </Button>
      </form>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={doVoid}
        loading={busy}
        title={`Annuler le ticket ${code} ?`}
        description="Ce ticket sera définitivement refusé à l'entrée. Cette action ne peut pas être annulée."
        confirmLabel="Oui, annuler le ticket"
      />
    </Card>
  );
}

export function HistoryPanel({ eventId }: { eventId: string }) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  return (
    <div className="grid gap-4 [&>*]:min-w-0">
      <div className="flex flex-wrap justify-end">
        <Button
          variant="secondary"
          loading={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await downloadFile(`/api/events/${eventId}/export.csv`, "tickets.csv");
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setExporting(false);
            }
          }}
        >
          <FileDown className="size-5" aria-hidden />
          Exporter les tickets (CSV)
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        <ScansLog eventId={eventId} />
        <div className="grid content-start gap-4 [&>*]:min-w-0">
          <VoidTicket eventId={eventId} />
          <SalesLog eventId={eventId} />
        </div>
      </div>
    </div>
  );
}
