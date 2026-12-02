"use client";

import { ArrowRight } from "lucide-react";
import type { PublicEventCardDTO } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { ButtonLink } from "@/components/ui/button";
import { CARD_GRID, EventCard, EventCardSkeleton } from "@/components/catalog/event-card";

/** 6 premiers événements du catalogue ; la section disparaît s'il n'y en a aucun (ou en cas d'erreur). */
export function UpcomingEvents() {
  const { data, loading } = useApi<{ items: PublicEventCardDTO[] }>("/api/public/catalog?when=all");
  const items = (data?.items ?? []).slice(0, 6);
  if (!loading && items.length === 0) return null;
  return (
    <section className="border-t border-line py-16" aria-labelledby="a-venir">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="a-venir" className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Événements à venir
          </h2>
          <ButtonLink href="/evenements" variant="secondary">
            Voir tous les événements
            <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
        <div className={`mt-8 ${CARD_GRID}`}>
          {loading && !data
            ? [0, 1, 2, 3].map((i) => <EventCardSkeleton key={i} />)
            : items.map((ev) => <EventCard key={ev.slug} ev={ev} />)}
        </div>
      </div>
    </section>
  );
}
