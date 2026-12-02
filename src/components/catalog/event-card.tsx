import Link from "next/link";
import { MapPin, Ticket } from "lucide-react";
import type { OrganizerCardDTO, PublicEventCardDTO } from "@/types/contracts";
import { formatFCFA } from "@/lib/format";
import { cn } from "@/components/ui/cn";

const TZ = "Africa/Abidjan";
const DAY = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", timeZone: TZ });
const MON = new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: TZ });
const WHEN = new Intl.DateTimeFormat("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });

export function OrganizerChip({ o, className }: { o: OrganizerCardDTO; className?: string }) {
  return (
    <Link href={`/o/${o.slug}`} className={cn("inline-flex min-h-11 min-w-0 items-center gap-2 text-sm font-medium text-muted hover:text-fg", className)}>
      {o.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- logo public de la structure
        <img src={o.logoUrl} alt="" className="size-7 shrink-0 rounded-full object-cover ring-1 ring-line-strong" loading="lazy" />
      ) : (
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-3 text-xs font-bold text-fg" aria-hidden>
          {o.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="truncate">{o.name}</span>
    </Link>
  );
}

/** Carte d'événement de la vitrine : affiche, date en gros, lieu, prix d'appel, structure. */
export function EventCard({ ev, priority }: { ev: PublicEventCardDTO; priority?: boolean }) {
  const d = new Date(ev.startsAt);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-3xl border border-line bg-surface transition-colors hover:border-line-strong">
      <Link href={`/e/${ev.slug}`} className="flex flex-1 flex-col" aria-label={`${ev.name}, ${WHEN.format(d)} ${DAY.format(d)} ${MON.format(d)}`}>
        <div className="relative aspect-[4/5] overflow-hidden bg-surface-2">
          {ev.posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL signée Supabase de courte durée
            <img
              src={ev.posterUrl}
              alt=""
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex size-full items-center justify-center bg-signature opacity-60">
              <Ticket className="size-10 text-white" aria-hidden />
            </div>
          )}
          <div className="absolute left-3 top-3 flex flex-col items-center rounded-2xl bg-bg/85 px-3 py-1.5 text-center backdrop-blur" aria-hidden>
            <span className="font-display text-2xl font-extrabold leading-none tabular">{DAY.format(d)}</span>
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">{MON.format(d).replace(".", "")}</span>
          </div>
          {ev.soldOut && (
            <span className="absolute right-3 top-3 rounded-full bg-[#C8102E] px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">Complet</span>
          )}
        </div>
        <div className="flex flex-1 flex-col px-4 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent">{WHEN.format(d)}</p>
          <h3 className="mt-1 line-clamp-2 font-display text-lg font-bold leading-tight">{ev.name}</h3>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{[ev.venue, ev.city].filter(Boolean).join(" · ")}</span>
          </p>
          <p className="mt-auto pt-3 text-[15px] font-semibold">
            {ev.soldOut ? <span className="text-danger">Complet</span> : ev.fromPrice !== null ? <>À partir de {formatFCFA(ev.fromPrice)}</> : <span className="text-muted">Billets bientôt</span>}
          </p>
        </div>
      </Link>
      <div className="px-4 pb-2">
        <OrganizerChip o={ev.organizer} />
      </div>
    </article>
  );
}

export function EventCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-surface" aria-hidden>
      <div className="skeleton aspect-[4/5]" />
      <div className="space-y-2 p-4">
        <div className="skeleton h-3 w-1/3 rounded" />
        <div className="skeleton h-5 w-3/4 rounded" />
        <div className="skeleton h-4 w-1/2 rounded" />
      </div>
    </div>
  );
}

export const CARD_GRID = "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4";
