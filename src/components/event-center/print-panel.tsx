"use client";

import { useState } from "react";
import { Copy, FileStack, Link2, StretchHorizontal } from "lucide-react";
import type { CreatePrintLinkInput, EventDTO } from "@/types/contracts";
import { api, downloadFile, errorMessage } from "@/lib/client/api";
import { copyText, whatsappShareUrl } from "@/lib/client/share";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, Segmented } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import { WhatsAppIcon } from "@/components/brand";

const nf = new Intl.NumberFormat("fr-FR");
const dt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });

export function PrintPanel({ event }: { event: EventDTO }) {
  const toast = useToast();
  const [type, setType] = useState<string>("all");
  const [busy, setBusy] = useState<"a4" | "single" | null>(null);
  const [hours, setHours] = useState<"24" | "72" | "168">("72");
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);

  const selected = event.ticketTypes.find((t) => t.id === type);
  const count = selected ? selected.quantity : event.ticketTypes.reduce((s, t) => s + t.quantity, 0);

  async function dl(layout: "a4" | "single") {
    setBusy(layout);
    try {
      const q = new URLSearchParams({ layout });
      if (selected) q.set("type", selected.id);
      await downloadFile(`/api/events/${event.id}/tickets.pdf?${q}`, `tickets-${layout}${selected ? `-${selected.name}` : ""}.pdf`);
      toast.success("PDF téléchargé.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function createLink() {
    setLinkBusy(true);
    try {
      const body: CreatePrintLinkInput = { expiresInHours: parseInt(hours, 10) };
      setLink(await api<{ url: string; expiresAt: string }>(`/api/events/${event.id}/print-links`, { body }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLinkBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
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
        <p className="mt-4 text-sm text-muted">
          {nf.format(count)} tickets (hors ventes sur place) · A4 : environ {nf.format(Math.ceil(count / 2))} pages
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Button size="lg" onClick={() => dl("a4")} loading={busy === "a4"} disabled={busy !== null}>
            <FileStack className="size-5" aria-hidden />
            PDF A4 · 2 par page
          </Button>
          <Button size="lg" variant="secondary" onClick={() => dl("single")} loading={busy === "single"} disabled={busy !== null}>
            <StretchHorizontal className="size-5 rotate-90" aria-hidden />
            Unitaire 9:16
          </Button>
        </div>
        <p className="mt-3 text-xs text-subtle">A4 avec traits de coupe. Imprimez à l&apos;échelle 100 %. La préparation d&apos;un gros PDF peut prendre une minute.</p>
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <Link2 className="size-5" aria-hidden /> Lien pour l&apos;imprimeur
        </h2>
        <p className="mt-1 text-sm text-muted">Votre imprimeur télécharge les PDF lui-même, sans compte. Le lien expire automatiquement.</p>
        {!link ? (
          <>
            <p className="mt-4 text-sm font-medium">Valable</p>
            <Segmented
              className="mt-1.5"
              label="Durée de validité"
              value={hours}
              onChange={setHours}
              options={[
                { value: "24", label: "24 h" },
                { value: "72", label: "3 jours" },
                { value: "168", label: "7 jours" },
              ]}
            />
            <Button className="mt-4" size="lg" block onClick={createLink} loading={linkBusy}>
              Créer le lien
            </Button>
          </>
        ) : (
          <div className="mt-4">
            <p className="break-all rounded-2xl bg-surface-2 px-4 py-3 font-mono text-sm">{link.url}</p>
            <p className="mt-2 text-xs text-subtle">Expire le {dt.format(new Date(link.expiresAt))}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Button
                variant="secondary"
                size="lg"
                onClick={async () => ((await copyText(link.url)) ? toast.success("Lien copié.") : toast.error("Copie impossible."))}
              >
                <Copy className="size-5" aria-hidden />
                Copier
              </Button>
              <ButtonLink
                href={whatsappShareUrl(`Bonjour, voici les tickets à imprimer pour « ${event.name} » : ${link.url}\nImprimez à l'échelle 100 % et coupez sur les traits.`)}
                external
                variant="whatsapp"
                size="lg"
              >
                <WhatsAppIcon />
                WhatsApp
              </ButtonLink>
            </div>
            <button type="button" onClick={() => setLink(null)} className="mt-3 min-h-11 text-sm font-semibold text-accent">
              Créer un autre lien
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
