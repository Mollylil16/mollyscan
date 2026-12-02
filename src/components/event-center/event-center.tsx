"use client";

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Globe, History, MapPin, Printer, Radio, ScanLine } from "lucide-react";
import type { EventDTO } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { formatEventDate } from "@/lib/format";
import { Badge, ErrorState, Skeleton } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { StatsPanel } from "./stats-panel";
import { PrintPanel } from "./print-panel";
import { ScannersPanel } from "./scanners-panel";
import { HistoryPanel } from "./history-panel";
import { FinalizeDraft } from "./finalize-draft";
import { ReplacePoster } from "./replace-poster";
import { OnlinePanel } from "./online-panel";
import { CategoryCreatives } from "./category-creatives";

type Tab = "live" | "online" | "print" | "scanners" | "history";
const TABS: { id: Tab; label: string; icon: typeof Radio }[] = [
  { id: "live", label: "Direct", icon: Radio },
  { id: "online", label: "En ligne", icon: Globe },
  { id: "print", label: "Impression", icon: Printer },
  { id: "scanners", label: "Scanneurs", icon: ScanLine },
  { id: "history", label: "Historique", icon: History },
];

export function EventCenterSkeleton() {
  return (
    <div aria-busy>
      <Skeleton className="h-5 w-32" />
      <div className="mt-6 flex gap-4">
        <Skeleton className="aspect-[16/9] w-28 rounded-2xl sm:w-40" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <Skeleton className="mt-8 h-12 rounded-2xl" />
      <Skeleton className="mt-4 h-64 rounded-3xl" />
    </div>
  );
}

export function EventCenter({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useApi<{ event: EventDTO }>(`/api/events/${id}`);
  const [tab, setTab] = useState<Tab>("live");

  if (loading && !data) return <EventCenterSkeleton />;
  if (!data) {
    return (
      <ErrorState
        message={error?.status === 404 ? "Événement introuvable. Il a peut-être été supprimé." : (error?.message ?? "Événement indisponible.")}
        onRetry={error?.status === 404 ? undefined : () => reload()}
      />
    );
  }
  const ev = data.event;

  return (
    <div>
      <Link href="/tableau-de-bord" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden />
        Tous les événements
      </Link>
      <header className="mt-3 flex items-start gap-4">
        {(ev.ticketBgUrl || ev.posterUrl) && (
          // eslint-disable-next-line @next/next/no-img-element -- URL signée Supabase de courte durée
          <img src={(ev.ticketBgUrl ?? ev.posterUrl)!} alt="" className="aspect-[16/9] w-28 shrink-0 rounded-xl object-cover shadow-lg sm:w-40" />
        )}
        <div className="min-w-0 flex-1">
          {ev.status === "draft" ? <Badge tone="warn">Brouillon</Badge> : <Badge tone="ok">Tickets générés</Badge>}
          <h1 className="mt-2 font-display text-2xl font-bold leading-tight tracking-tight sm:text-4xl">{ev.name}</h1>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-4" aria-hidden /> {formatEventDate(ev.startsAt)}
            </span>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <MapPin className="size-4 shrink-0" aria-hidden /> <span className="truncate">{ev.venue}</span>
            </span>
          </p>
          {ev.status === "published" && (
            <div className="mt-3">
              <ReplacePoster event={ev} onDone={() => void reload(true)} />
            </div>
          )}
        </div>
      </header>

      {ev.status === "draft" ? (
        <div className="mt-8">
          <FinalizeDraft event={ev} onDone={() => void reload()} />
        </div>
      ) : (
        <>
          <nav className="sticky top-16 z-30 -mx-4 mt-8 bg-bg/90 px-4 py-2 backdrop-blur sm:mx-0 sm:px-0" aria-label="Sections de l'événement">
            <ul className="grid grid-cols-5 gap-1 rounded-2xl bg-surface-2 p-1">
              {TABS.map((t) => {
                const on = t.id === tab;
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setTab(t.id)}
                      aria-current={on ? "page" : undefined}
                      className={cn(
                        "flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold sm:flex-row sm:gap-2 sm:text-sm",
                        on ? "bg-surface text-fg shadow-sm ring-1 ring-line-strong" : "text-muted hover:text-fg",
                      )}
                    >
                      <span className="relative">
                        <t.icon className="size-4" aria-hidden />
                        {t.id === "online" && !!ev.pendingOrders && (
                          <span className="absolute -right-3 -top-2 inline-flex min-w-4 items-center justify-center rounded-full bg-rose px-1 text-[10px] font-bold leading-4 text-white">
                            {ev.pendingOrders}
                            <span className="sr-only"> commandes en attente</span>
                          </span>
                        )}
                      </span>
                      {t.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="mt-6">
            {tab === "live" && <StatsPanel eventId={ev.id} />}
            {tab === "online" && <OnlinePanel event={ev} onChanged={() => void reload(true)} />}
            {tab === "print" && (
              <div className="grid gap-4">
                <CategoryCreatives event={ev} onDone={() => void reload(true)} />
                <PrintPanel event={ev} />
              </div>
            )}
            {tab === "scanners" && <ScannersPanel event={ev} />}
            {tab === "history" && <HistoryPanel eventId={ev.id} />}
          </div>
        </>
      )}
    </div>
  );
}
