"use client";

import { useState } from "react";
import { Copy, FileStack, Link2, ShieldAlert, StretchHorizontal } from "lucide-react";
import type { CreatePrintLinkInput, EventDTO, PrintInfoDTO, PrintLinkDTO } from "@/types/contracts";
import { api, downloadFile, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/hooks";
import { copyText, whatsappShareUrl } from "@/lib/client/share";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, Card, ErrorState, Segmented, Skeleton } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import { WhatsAppIcon } from "@/components/brand";

const nf = new Intl.NumberFormat("fr-FR");
const dt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Abidjan" });

function partLabel(p: PrintInfoDTO["parts"][number], single: boolean) {
  const range = `N° ${nf.format(p.fromSerial)} à ${nf.format(p.toSerial)}`;
  return single ? `Tous les tickets — ${range}` : `Partie ${p.part} — ${range}`;
}

function linkStatus(l: PrintLinkDTO, now: number): { label: string; tone: "ok" | "neutral" | "danger" | "warn" } {
  if (l.revokedAt) return { label: "Révoqué", tone: "danger" };
  if (new Date(l.expiresAt).getTime() <= now) return { label: "Expiré", tone: "neutral" };
  if (l.downloads >= l.maxDownloads) return { label: "Épuisé", tone: "warn" };
  return { label: "Actif", tone: "ok" };
}

function Downloads({ event }: { event: EventDTO }) {
  const toast = useToast();
  const [type, setType] = useState<string>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const selected = event.ticketTypes.find((t) => t.id === type);
  const { data: info, error, loading, reload } = useApi<PrintInfoDTO>(
    `/api/events/${event.id}/print-info${selected ? `?type=${encodeURIComponent(selected.id)}` : ""}`,
  );

  async function dl(layout: "a4" | "single", part: number) {
    const key = `${layout}-${part}`;
    setBusy(key);
    try {
      const q = new URLSearchParams({ layout, part: String(part) });
      if (selected) q.set("type", selected.id);
      await downloadFile(
        `/api/events/${event.id}/tickets.pdf?${q}`,
        `tickets-${layout}${selected ? `-${selected.name}` : ""}-partie-${part}.pdf`,
      );
      toast.success(`Partie ${part} téléchargée.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Télécharger les tickets</h2>
      <p className="mt-1 text-sm text-muted">Choisissez une catégorie ou tout l&apos;événement.</p>
      <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Catégorie à imprimer">
        {[{ id: "all", name: "Tout", color: "" }, ...event.ticketTypes].map((t) => {
          const on = t.id === type;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setType(t.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold",
                on ? "border-transparent bg-cta text-cta-fg" : "border-line-strong text-muted hover:text-fg",
              )}
            >
              {t.color && <span className="size-3 rounded-full ring-1 ring-inset ring-black/20" style={{ background: t.color }} aria-hidden />}
              {t.name}
            </button>
          );
        })}
      </div>

      {loading && !info ? (
        <div className="mt-5 space-y-3" aria-busy>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : error && !info ? (
        <ErrorState className="mt-5" message={error.message} onRetry={() => reload()} />
      ) : info && info.totalTickets === 0 ? (
        <p className="mt-5 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-muted">Aucun ticket à imprimer dans cette sélection.</p>
      ) : info ? (
        <>
          <p className="mt-5 text-sm text-muted">
            {nf.format(info.totalTickets)} tickets à imprimer
            {info.parts.length > 1 && ` · ${info.parts.length} fichiers de ${nf.format(info.partSize)} tickets maximum`}.
          </p>
          <ul className="mt-3 space-y-3">
            {info.parts.map((p) => (
              <li key={p.part} className="rounded-2xl bg-surface-2 p-3 sm:p-4">
                <p className="font-semibold">{partLabel(p, info.parts.length === 1)}</p>
                <p className="text-sm text-subtle">
                  {nf.format(p.count)} tickets · A4 : {nf.format(Math.ceil(p.count / 3))} pages
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <Button onClick={() => dl("a4", p.part)} loading={busy === `a4-${p.part}`} disabled={busy !== null}>
                    <FileStack className="size-5" aria-hidden />
                    PDF A4 · 3 par page
                  </Button>
                  <Button variant="secondary" onClick={() => dl("single", p.part)} loading={busy === `single-${p.part}`} disabled={busy !== null}>
                    <StretchHorizontal className="size-5 rotate-90" aria-hidden />
                    Unitaire 16:9
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="mt-4 text-xs leading-relaxed text-subtle">
        Les tickets déjà utilisés ou annulés sont exclus. A4 avec traits de coupe, à imprimer à l&apos;échelle 100 %.
      </p>
    </Card>
  );
}

function PrinterLinks({ event }: { event: EventDTO }) {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ items: PrintLinkDTO[] }>(`/api/events/${event.id}/print-links`);
  const [hours, setHours] = useState<"24" | "48" | "72">("24");
  const [created, setCreated] = useState<{ url: string; expiresAt: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoke, setRevoke] = useState<PrintLinkDTO | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [now] = useState(() => Date.now());

  async function create() {
    setCreating(true);
    try {
      const body: CreatePrintLinkInput = { expiresInHours: parseInt(hours, 10) };
      const res = await api<{ url: string; expiresAt: string }>(`/api/events/${event.id}/print-links`, { body });
      setCreated(res);
      void reload(true);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function doRevoke() {
    if (!revoke) return;
    setRevoking(true);
    try {
      await api(`/api/events/${event.id}/print-links/${revoke.id}`, { method: "DELETE" });
      toast.success("Lien révoqué : il ne fonctionne plus.");
      setRevoke(null);
      void reload(true);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRevoking(false);
    }
  }

  const items = data?.items ?? [];

  return (
    <Card>
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <Link2 className="size-5" aria-hidden /> Liens pour l&apos;imprimeur
      </h2>
      <p className="mt-1 text-sm text-muted">Votre imprimeur télécharge les PDF lui-même, sans compte. Le lien expire et se révoque.</p>
      <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[rgb(255_181_71/0.12)] px-3 py-2.5 text-sm font-medium text-warn">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        Envoyez ce lien en privé à l&apos;imprimeur, jamais dans un groupe. Révoquez-le dès la réception des tirages.
      </p>

      {created ? (
        <div className="mt-4">
          <p className="text-sm font-medium">Nouveau lien (copiez-le maintenant)</p>
          <p className="mt-1.5 break-all rounded-2xl bg-surface-2 px-4 py-3 font-mono text-sm">{created.url}</p>
          <p className="mt-2 text-xs text-subtle">Expire le {dt.format(new Date(created.expiresAt))}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Button variant="secondary" size="lg" onClick={async () => ((await copyText(created.url)) ? toast.success("Lien copié.") : toast.error("Copie impossible."))}>
              <Copy className="size-5" aria-hidden />
              Copier
            </Button>
            <ButtonLink
              href={whatsappShareUrl(`Bonjour, voici les tickets à imprimer pour « ${event.name} » : ${created.url}\nImprimez à l'échelle 100 % et coupez sur les traits. Merci de ne pas transférer ce lien.`)}
              external
              variant="whatsapp"
              size="lg"
            >
              <WhatsAppIcon />
              WhatsApp (en privé)
            </ButtonLink>
          </div>
          <button type="button" onClick={() => setCreated(null)} className="mt-2 min-h-11 text-sm font-semibold text-accent">
            Créer un autre lien
          </button>
        </div>
      ) : (
        <div className="mt-4">
          <p className="text-sm font-medium">Valable</p>
          <Segmented
            className="mt-1.5"
            label="Durée de validité"
            value={hours}
            onChange={setHours}
            options={[
              { value: "24", label: "24 h" },
              { value: "48", label: "48 h" },
              { value: "72", label: "72 h" },
            ]}
          />
          <Button className="mt-4" size="lg" block onClick={create} loading={creating}>
            Créer un lien
          </Button>
        </div>
      )}

      <h3 className="mt-6 text-sm font-semibold text-muted">Liens créés</h3>
      {loading && !data ? (
        <Skeleton className="mt-2 h-16 rounded-2xl" />
      ) : error && !data ? (
        <ErrorState className="mt-2" message={error.message} onRetry={() => reload()} />
      ) : items.length === 0 ? (
        <p className="mt-2 text-sm text-subtle">Aucun lien pour l&apos;instant.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {items.map((l) => {
            const st = linkStatus(l, now);
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-[15px] font-medium">
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="tabular">
                      {l.downloads} / {l.maxDownloads} téléchargements
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-subtle">
                    Créé le {dt.format(new Date(l.createdAt))} · expire le {dt.format(new Date(l.expiresAt))}
                  </p>
                </div>
                {st.label === "Actif" || st.label === "Épuisé" ? (
                  <Button variant="secondary" size="sm" className="min-h-11" onClick={() => setRevoke(l)}>
                    Révoquer
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={!!revoke}
        onClose={() => setRevoke(null)}
        onConfirm={doRevoke}
        loading={revoking}
        title="Révoquer ce lien ?"
        description="L'imprimeur ne pourra plus télécharger les tickets avec ce lien. Vous pourrez en créer un nouveau."
        confirmLabel="Révoquer le lien"
      />
    </Card>
  );
}

export function PrintPanel({ event }: { event: EventDTO }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Downloads event={event} />
      <PrinterLinks event={event} />
    </div>
  );
}
