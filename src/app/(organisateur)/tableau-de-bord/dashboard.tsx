"use client";

import Link from "next/link";
import { CalendarDays, MapPin, Plus, Ticket } from "lucide-react";
import { m } from "motion/react";
import type { EventDTO } from "@/types/contracts";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, ErrorState, Progress, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/hooks";
import { formatEventDate } from "@/lib/format";

type EventListItem = EventDTO & { totalIssued: number; totalScanned: number };

const nf = new Intl.NumberFormat("fr-FR");

function EventCard({ ev, index }: { ev: EventListItem; index: number }) {
  const ratio = ev.totalIssued > 0 ? ev.totalScanned / ev.totalIssued : 0;
  const planned = ev.ticketTypes.reduce((s, t) => s + t.quantity, 0);
  return (
    <m.li initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 6) * 0.05 }}>
      <Link
        href={`/evenements/${ev.id}`}
        className="group flex h-full gap-4 rounded-3xl border border-line bg-surface p-3 pr-4 transition-colors hover:border-line-strong hover:bg-surface-2 sm:flex-col sm:p-4"
      >
        <div className="relative aspect-[16/9] w-32 shrink-0 self-start overflow-hidden rounded-2xl bg-surface-3 sm:w-full">
          {ev.ticketBgUrl || ev.posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL signée Supabase de courte durée
            <img
              src={(ev.ticketBgUrl ?? ev.posterUrl)!}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex size-full items-center justify-center bg-signature opacity-60">
              <Ticket className="size-8 text-white" aria-hidden />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col py-1 sm:py-0">
          <div className="mb-2">
            {ev.status === "draft" ? <Badge tone="warn">Brouillon</Badge> : <Badge tone="ok">Tickets prêts</Badge>}
            {!!ev.pendingOrders && (
              <Badge tone="accent" className="ml-1.5">
                {ev.pendingOrders} commande{ev.pendingOrders > 1 ? "s" : ""} à vérifier
              </Badge>
            )}
          </div>
          <h2 className="line-clamp-2 font-display text-lg font-bold leading-tight">{ev.name}</h2>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
            <CalendarDays className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{formatEventDate(ev.startsAt)}</span>
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{ev.venue}</span>
          </p>
          <div className="mt-auto pt-4">
            {ev.status === "draft" ? (
              <p className="text-sm text-subtle">{nf.format(planned)} tickets prévus · à générer</p>
            ) : (
              <>
                <div className="mb-1.5 flex items-baseline justify-between text-sm">
                  <span className="text-muted">Entrées</span>
                  <span className="tabular font-semibold">
                    {nf.format(ev.totalScanned)} <span className="font-normal text-subtle">/ {nf.format(ev.totalIssued)}</span>
                  </span>
                </div>
                <Progress value={ratio} label={`${nf.format(ev.totalScanned)} entrées sur ${nf.format(ev.totalIssued)} tickets`} />
              </>
            )}
          </div>
        </div>
      </Link>
    </m.li>
  );
}

export function Dashboard() {
  const { data, error, loading, reload } = useApi<{ events: EventListItem[] }>("/api/events");
  const events = data?.events ?? [];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Vos événements</h1>
          <p className="mt-1 text-muted">Créez, imprimez et suivez les entrées en direct.</p>
        </div>
        {events.length > 0 && (
          <span className="hidden sm:block">
            <ButtonLink href="/evenements/nouveau" size="lg">
              <Plus className="size-5" aria-hidden />
              Créer un événement
            </ButtonLink>
          </span>
        )}
      </div>

      <div className="mt-8">
        {loading && !data ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy aria-label="Chargement des événements">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex gap-4 rounded-3xl border border-line bg-surface p-3 sm:flex-col sm:p-4">
                <Skeleton className="aspect-[16/9] w-32 rounded-2xl sm:w-full" />
                <div className="flex flex-1 flex-col gap-2 py-1">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="mt-auto h-2 w-full" />
                </div>
              </li>
            ))}
          </ul>
        ) : error && !data ? (
          <ErrorState message={error.message} onRetry={() => reload()} />
        ) : events.length === 0 ? (
          <EmptyState
            icon={<Ticket className="size-7" aria-hidden />}
            title="Votre premier événement vous attend"
            body="Importez votre affiche, définissez vos catégories de tickets et générez des QR codes uniques en quelques minutes."
            action={
              <ButtonLink href="/evenements/nouveau" size="lg">
                <Plus className="size-5" aria-hidden />
                Créer mon événement
              </ButtonLink>
            }
          />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((ev, i) => (
              <EventCard key={ev.id} ev={ev} index={i} />
            ))}
          </ul>
        )}
      </div>

      {events.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:hidden">
          <ButtonLink href="/evenements/nouveau" size="lg" block className="shadow-[var(--shadow-lg)]">
            <Plus className="size-5" aria-hidden />
            Créer un événement
          </ButtonLink>
        </div>
      )}
    </div>
  );
}
