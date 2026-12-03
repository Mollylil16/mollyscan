"use client";

import { useState } from "react";
import { Check, Copy, Globe, ShieldAlert, X } from "lucide-react";
import type { EventDTO, OrderDTO, OrderStatus, UpdateOnlineSalesInput } from "@/types/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { useApi, useVisiblePolling } from "@/lib/client/hooks";
import { appUrl, copyText, whatsappShareUrl } from "@/lib/client/share";
import { DEFAULT_WAVE_NUMBER, formatFCFA, formatTime } from "@/lib/format";
import { cleanPayLink, payLinkError, WavePaymentFields, waveNumberError, type WaveMode } from "@/components/wave-payment-fields";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Badge, Card, ColorDot, ErrorState, Segmented, Skeleton, Switch } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { WhatsAppIcon } from "@/components/brand";

const nf = new Intl.NumberFormat("fr-FR");
const STATUS_LABEL: Record<OrderStatus, { label: string; tone: "warn" | "ok" | "danger" | "neutral" }> = {
  pending: { label: "En attente", tone: "warn" },
  confirmed: { label: "Confirmée", tone: "ok" },
  rejected: { label: "Rejetée", tone: "danger" },
  expired: { label: "Expirée", tone: "neutral" },
};

function Settings({ event, onSaved }: { event: EventDTO; onSaved: () => void }) {
  const toast = useToast();
  const paid = event.ticketTypes.filter((t) => t.kind === "paid");
  const [enabled, setEnabled] = useState(!!event.onlineSalesEnabled);
  const [listed, setListed] = useState(event.listed ?? true);
  const [waveMode, setWaveMode] = useState<WaveMode>(event.wavePayLink ? "link" : "number");
  const [payLink, setPayLink] = useState(event.wavePayLink ?? "");
  const [waveNumber, setWaveNumber] = useState(event.waveNumber ?? DEFAULT_WAVE_NUMBER);
  const [quotas, setQuotas] = useState<Record<string, string>>(() => Object.fromEntries(paid.map((t) => [t.id, String(t.onlineQuantity ?? 0)])));
  const [saving, setSaving] = useState(false);
  const url = event.slug ? appUrl(`/e/${event.slug}`) : null;

  async function save() {
    const waveErr = waveMode === "link" ? payLinkError(payLink) : waveNumberError(waveNumber);
    if (waveErr) return toast.error(waveErr);
    const body: UpdateOnlineSalesInput = {
      enabled,
      listed,
      waveNumber,
      wavePayLink: waveMode === "link" ? cleanPayLink(payLink) : null,
      quotas: paid.map((t) => ({ ticketTypeId: t.id, onlineQuantity: parseInt(quotas[t.id] || "0", 10) || 0 })),
    };
    if (enabled && body.quotas.every((q) => q.onlineQuantity === 0)) return toast.error("Indiquez au moins un quota en ligne supérieur à 0.");
    setSaving(true);
    try {
      await api(`/api/events/${event.id}/online`, { method: "PATCH", body });
      toast.success(enabled ? "Vente en ligne enregistrée." : "Vente en ligne désactivée.");
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <Globe className="size-5" aria-hidden /> Vente en ligne
      </h2>
      {url && event.onlineSalesEnabled && (
        <div className="mt-4">
          <p className="text-sm font-medium">Lien de votre billetterie</p>
          <p className="mt-1.5 break-all rounded-2xl bg-surface-2 px-4 py-3 font-mono text-sm">{url}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={async () => ((await copyText(url)) ? toast.success("Lien copié.") : toast.error("Copie impossible."))}>
              <Copy className="size-4" aria-hidden />
              Copier
            </Button>
            <ButtonLink href={whatsappShareUrl(`Billets pour « ${event.name} » : ${url}`)} external variant="whatsapp">
              <WhatsAppIcon />
              Partager
            </ButtonLink>
          </div>
        </div>
      )}
      <div className="mt-5 border-t border-line pt-4">
        <Switch checked={enabled} onChange={setEnabled} label="Vente en ligne activée" description="Page publique, paiement Wave vérifié par vous." />
        <Switch
          checked={listed}
          onChange={setListed}
          disabled={!enabled}
          label="Afficher dans la vitrine MollyScan"
          description="Liste publique des événements à venir (/evenements)."
        />
        <div className="mt-4">
          <WavePaymentFields mode={waveMode} onMode={setWaveMode} link={payLink} onLink={setPayLink} number={waveNumber} onNumber={setWaveNumber} />
        </div>
        {paid.length === 0 ? (
          <p className="mt-3 text-sm text-subtle">Aucune catégorie payante : la vente en ligne n&apos;est pas possible.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {paid.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 px-3 py-2">
                <ColorDot color={t.color} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.name}</span>
                  <span className="text-xs text-subtle">{formatFCFA(t.price ?? 0)} · {nf.format(t.quantity)} imprimés</span>
                </span>
                <label className="sr-only" htmlFor={`q-${t.id}`}>
                  Billets en ligne pour {t.name}
                </label>
                <input
                  id={`q-${t.id}`}
                  inputMode="numeric"
                  value={quotas[t.id] ?? ""}
                  onChange={(e) => setQuotas((q) => ({ ...q, [t.id]: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                  className="h-11 w-20 rounded-xl border border-line-strong bg-surface px-2 text-center font-semibold tabular"
                />
                <span className="w-12 text-xs text-subtle">en ligne</span>
              </li>
            ))}
          </ul>
        )}
        <Button className="mt-4" block onClick={save} loading={saving} disabled={paid.length === 0}>
          Enregistrer
        </Button>
      </div>
    </Card>
  );
}

function Orders({ event, onChanged }: { event: EventDTO; onChanged: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<OrderStatus>("pending");
  const { data, error, loading, reload } = useApi<{ items: OrderDTO[] }>(`/api/events/${event.id}/orders?status=${status}`);
  useVisiblePolling(() => void reload(true), 20_000, status === "pending");
  const [confirm, setConfirm] = useState<OrderDTO | null>(null);
  const [reject, setReject] = useState<OrderDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ order: OrderDTO; whatsappUrl: string } | null>(null);

  async function act(kind: "confirm" | "reject", o: OrderDTO) {
    setBusy(true);
    try {
      const res = await api<{ order: OrderDTO; whatsappUrl?: string }>(`/api/events/${event.id}/orders/${o.id}/${kind}`, { method: "POST", body: {} });
      if (kind === "confirm" && res.whatsappUrl) setSent({ order: res.order, whatsappUrl: res.whatsappUrl });
      else toast.success("Commande rejetée.");
      setConfirm(null);
      setReject(null);
      void reload(true);
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const items = data?.items ?? [];
  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Commandes</h2>
      <p className="mt-1 flex items-start gap-2 text-sm text-warn">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        Confirmez seulement après avoir retrouvé le paiement (montant et référence) dans votre relevé Wave.
      </p>
      <Segmented
        className="mt-4"
        label="Filtrer les commandes"
        value={status}
        onChange={setStatus}
        options={[
          { value: "pending", label: `En attente${event.pendingOrders ? ` (${event.pendingOrders})` : ""}` },
          { value: "confirmed", label: "Confirmées" },
          { value: "rejected", label: "Rejetées" },
        ]}
      />
      {loading && !data ? (
        <Skeleton className="mt-4 h-24 rounded-2xl" />
      ) : error && !data ? (
        <ErrorState className="mt-4" message={error.message} onRetry={() => reload()} />
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">Aucune commande {STATUS_LABEL[status].label.toLowerCase()}.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {items.map((o) => (
            <li key={o.id} className="py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-xl font-bold tabular">{formatFCFA(o.amount)}</p>
                  <p className="text-sm">
                    {o.quantity} × {o.typeName}
                  </p>
                </div>
                <div className="text-right">
                  <Badge tone={STATUS_LABEL[o.status].tone}>{STATUS_LABEL[o.status].label}</Badge>
                  <p className="mt-1 font-mono text-xs text-muted">{formatTime(o.createdAt)}</p>
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-subtle">Réf. Wave</dt>
                <dd className="break-all font-mono font-semibold">{o.waveRef}</dd>
                <dt className="text-subtle">Acheteur</dt>
                <dd className="truncate">{o.buyerName}</dd>
                <dt className="text-subtle">Téléphone</dt>
                <dd className="font-mono">+{o.buyerPhone}</dd>
              </dl>
              {o.status === "pending" && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => setReject(o)}>
                    <X className="size-4" aria-hidden />
                    Rejeter
                  </Button>
                  <Button onClick={() => setConfirm(o)}>
                    <Check className="size-4" aria-hidden />
                    Confirmer
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && act("confirm", confirm)}
        loading={busy}
        tone="primary"
        title={confirm ? `Confirmer ${formatFCFA(confirm.amount)} ?` : ""}
        description={confirm ? `Vous avez retrouvé la référence ${confirm.waveRef} et ce montant dans votre relevé Wave. ${confirm.quantity} billet(s) seront créés.` : ""}
        confirmLabel="Oui, paiement reçu"
      />
      <ConfirmDialog
        open={!!reject}
        onClose={() => setReject(null)}
        onConfirm={() => reject && act("reject", reject)}
        loading={busy}
        title="Rejeter cette commande ?"
        description="Les places réservées seront libérées. L'acheteur verra que sa commande est refusée."
        confirmLabel="Rejeter la commande"
      />
      <Dialog open={!!sent} onClose={() => setSent(null)} title="Billets créés" description={sent ? `${sent.order.quantity} billet(s) pour ${sent.order.buyerName}. Envoyez-les maintenant :` : ""}>
        {sent && (
          <ButtonLink href={sent.whatsappUrl} external variant="whatsapp" size="xl" block onClick={() => setTimeout(() => setSent(null), 500)}>
            <WhatsAppIcon className="size-6" />
            Envoyer les billets sur WhatsApp
          </ButtonLink>
        )}
      </Dialog>
    </Card>
  );
}

export function OnlinePanel({ event, onChanged }: { event: EventDTO; onChanged: () => void }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr] [&>*]:min-w-0">
      <Settings event={event} onSaved={onChanged} />
      <Orders event={event} onChanged={onChanged} />
    </div>
  );
}
