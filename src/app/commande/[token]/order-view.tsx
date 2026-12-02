"use client";

import { use, useEffect, useState } from "react";
import { m } from "motion/react";
import { BookmarkPlus, CircleCheckBig, Clock3, Copy, OctagonX, RefreshCw } from "lucide-react";
import type { PublicOrderDTO, PublicTicketDTO } from "@/types/contracts";
import { api } from "@/lib/client/api";
import { useApi, useVisiblePolling } from "@/lib/client/hooks";
import { loadRemoteImage } from "@/lib/client/ticket-canvas";
import { appUrl, copyText } from "@/lib/client/share";
import { formatEventDate, formatFCFA, ORDER_TTL_HOURS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { TicketCard, type TicketBg } from "@/components/ticket/ticket-card";
import { Shell } from "@/app/t/[code]/ticket-view";
import { creaOf } from "@/components/event-wizard/creative-picker";

function Summary({ o }: { o: PublicOrderDTO }) {
  return (
    <dl className="mt-5 grid grid-cols-2 gap-3 rounded-3xl bg-surface p-4 text-sm">
      <div className="col-span-2">
        <dt className="text-muted">Événement</dt>
        <dd className="font-semibold">{o.event.name}</dd>
        <dd className="text-muted">
          {formatEventDate(o.event.startsAt)} · {o.event.venue}
        </dd>
      </div>
      <div>
        <dt className="text-muted">Billets</dt>
        <dd className="font-semibold">
          {o.quantity} × {o.typeName}
        </dd>
      </div>
      <div>
        <dt className="text-muted">Montant</dt>
        <dd className="font-semibold tabular">{formatFCFA(o.amount)}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-muted">Au nom de</dt>
        <dd className="font-semibold">{o.buyerName}</dd>
      </div>
    </dl>
  );
}

function ConfirmedTickets({ o }: { o: PublicOrderDTO }) {
  const [tickets, setTickets] = useState<PublicTicketDTO[] | null>(null);
  const [bg, setBg] = useState<TicketBg | undefined>(undefined);
  const codes = o.tickets.map((t) => t.code).join(",");
  const eventBg = o.event.ticketBgUrl;

  useEffect(() => {
    let alive = true;
    Promise.all(codes.split(",").filter(Boolean).map((c) => api<PublicTicketDTO>(`/api/tickets/${encodeURIComponent(c)}`)))
      .then((list) => {
        if (!alive) return;
        setTickets(list);
        // une commande = une catégorie : sa créa éventuelle, sinon l'affiche de l'événement
        const url = (list[0] && creaOf(list[0]).ticketBgUrl) || eventBg;
        if (url) loadRemoteImage(url).then((b) => alive && setBg(b)).catch(() => alive && setBg(null));
        else setBg(null);
      })
      .catch(() => alive && setTickets([]));
    return () => {
      alive = false;
    };
  }, [codes, eventBg]);

  if (!tickets) return <Skeleton className="mt-6 aspect-[16/9] w-full rounded-2xl" />;
  if (tickets.length === 0) return <ErrorState className="mt-6" message="Billets momentanément indisponibles. Rechargez la page." />;
  return (
    <div className="mt-6 space-y-12">
      {tickets.map((t, i) => (
        <section key={t.code} aria-label={`Billet ${i + 1} sur ${tickets.length}`}>
          {tickets.length > 1 && (
            <p className="mb-3 text-sm font-semibold uppercase tracking-wider text-subtle">
              Billet {i + 1} / {tickets.length}
            </p>
          )}
          <TicketCard t={t} bg={bg} shareUrl={appUrl(`/t/${t.code}`)} />
        </section>
      ))}
    </div>
  );
}

export function OrderView({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ order: PublicOrderDTO }>(`/api/public/orders/${encodeURIComponent(token)}`);
  const o = data?.order;
  // en attente : rafraîchissement automatique toutes les 20 s (onglet visible)
  useVisiblePolling(() => void reload(true), 20_000, o?.status === "pending");

  if (loading && !o) {
    return (
      <Shell>
        <Skeleton className="mt-6 h-40 rounded-3xl" />
      </Shell>
    );
  }
  if (!o) {
    return (
      <Shell>
        <ErrorState
          className="mt-10"
          message={error?.status === 404 ? "Commande introuvable. Vérifiez le lien reçu." : (error?.message ?? "Commande indisponible.")}
          onRetry={error?.status === 404 ? undefined : () => reload()}
        />
      </Shell>
    );
  }

  const copyLink = async () => ((await copyText(window.location.href)) ? toast.success("Lien de la commande copié.") : toast.error("Copie impossible."));

  return (
    <Shell>
      {o.status === "pending" && (
        <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-4 text-center">
          <span className="relative mx-auto inline-flex size-20 items-center justify-center rounded-full bg-[rgb(255_181_71/0.14)] text-warn">
            <Clock3 className="size-10" aria-hidden />
          </span>
          <h1 className="mt-5 font-display text-2xl font-bold">Paiement en cours de vérification</h1>
          <p className="mx-auto mt-2 max-w-md leading-relaxed text-muted">
            L&apos;organisateur vérifie votre paiement Wave. Vos billets apparaîtront ici, et vous recevrez un message WhatsApp.
          </p>
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-subtle" aria-live="polite">
            <RefreshCw className="size-4 animate-spin-slow" aria-hidden /> Mise à jour automatique
          </p>
          <Summary o={o} />
          <div className="mt-5 rounded-3xl border border-line-strong bg-surface-2 p-4 text-left">
            <p className="flex items-start gap-2 font-semibold">
              <BookmarkPlus className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
              Gardez cette page : ajoutez-la à vos favoris
            </p>
            <p className="mt-1 text-sm text-muted">C&apos;est le seul accès à vos billets. Sans validation sous {ORDER_TTL_HOURS} h, la commande expire.</p>
            <Button variant="secondary" block className="mt-3" onClick={copyLink}>
              <Copy className="size-4" aria-hidden />
              Copier le lien de cette page
            </Button>
          </div>
        </m.div>
      )}

      {o.status === "confirmed" && (
        <>
          <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-4 text-center">
            <CircleCheckBig className="mx-auto size-14 text-ok" aria-hidden />
            <h1 className="mt-3 font-display text-2xl font-bold">Paiement confirmé</h1>
            <p className="mt-1 text-muted">
              {o.quantity} billet{o.quantity > 1 ? "s" : ""} {o.typeName} · {o.event.name}
            </p>
          </m.div>
          <ConfirmedTickets o={o} />
          <Button variant="ghost" block className="mt-8" onClick={copyLink}>
            <Copy className="size-4" aria-hidden />
            Copier le lien de cette page
          </Button>
        </>
      )}

      {(o.status === "rejected" || o.status === "expired") && (
        <div className="mt-6 text-center" role="alert">
          <OctagonX className="mx-auto size-14 text-danger" aria-hidden />
          <h1 className="mt-3 font-display text-2xl font-bold">{o.status === "rejected" ? "Commande refusée" : "Commande expirée"}</h1>
          <p className="mx-auto mt-2 max-w-md leading-relaxed text-muted">
            {o.status === "rejected"
              ? "L'organisateur n'a pas pu retrouver votre paiement Wave. Si vous avez bien payé, contactez-le avec votre référence de transaction."
              : `Le paiement n'a pas été validé dans les ${ORDER_TTL_HOURS} h. Si vous avez payé, contactez l'organisateur avec votre référence Wave.`}
          </p>
          <Summary o={o} />
        </div>
      )}
    </Shell>
  );
}
