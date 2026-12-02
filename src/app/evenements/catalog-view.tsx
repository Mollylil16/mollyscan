"use client";

import { useEffect, useState } from "react";
import { Search, SearchX } from "lucide-react";
import type { PublicEventCardDTO } from "@/types/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/hooks";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";
import { EmptyState, ErrorState } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { useToast } from "@/components/ui/toast";
import { CARD_GRID, EventCard, EventCardSkeleton } from "@/components/catalog/event-card";

type When = "all" | "weekend" | "month";
type Page = { items: PublicEventCardDTO[]; nextCursor: string | null; cities: string[] };

const WHEN: { v: When; label: string }[] = [
  { v: "all", label: "Tous" },
  { v: "weekend", label: "Ce week-end" },
  { v: "month", label: "Ce mois" },
];

export function CatalogView() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [when, setWhen] = useState<When>("all");
  const [city, setCity] = useState("");
  const [more, setMore] = useState<{ key: string; items: PublicEventCardDTO[]; cursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ when });
  if (debounced) params.set("q", debounced);
  if (city) params.set("city", city);
  const key = params.toString();
  const { data, error, loading, reload } = useApi<Page>(`/api/public/catalog?${key}`);
  const knownCities = data?.cities ?? [];

  const extra = more?.key === key ? more : null;
  const items = [...(data?.items ?? []), ...(extra?.items ?? [])];
  const cursor = extra ? extra.cursor : (data?.nextCursor ?? null);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const res = await api<Page>(`/api/public/catalog?${key}&cursor=${encodeURIComponent(cursor)}`);
      setMore({ key, items: [...(extra?.items ?? []), ...res.items], cursor: res.nextCursor });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="mt-6">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-subtle" aria-hidden />
        <label htmlFor="q" className="sr-only">
          Rechercher un événement
        </label>
        <input
          id="q"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Artiste, soirée, lieu…"
          autoComplete="off"
          className={cn(inputClass, "rounded-full pl-12")}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-2" role="radiogroup" aria-label="Période">
          {WHEN.map((w) => (
            <button
              key={w.v}
              type="button"
              role="radio"
              aria-checked={when === w.v}
              onClick={() => setWhen(w.v)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold",
                when === w.v ? "border-transparent bg-cta text-cta-fg" : "border-line-strong text-muted hover:text-fg",
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
        {knownCities.length > 0 && (
          <>
            <label htmlFor="city" className="sr-only">
              Ville
            </label>
            <select
              id="city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="min-h-11 rounded-full border border-line-strong bg-surface-2 px-4 text-sm font-semibold text-fg"
            >
              <option value="">Toutes les villes</option>
              {knownCities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <div className="mt-6" aria-live="polite" aria-busy={loading}>
        {loading && !data ? (
          <div className={CARD_GRID}>
            {[0, 1, 2, 3].map((i) => (
              <EventCardSkeleton key={i} />
            ))}
          </div>
        ) : error && !data ? (
          <ErrorState message={error.message} onRetry={() => reload()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<SearchX className="size-7" aria-hidden />}
            title="Aucun événement trouvé"
            body={debounced || city || when !== "all" ? "Essayez une autre recherche, une autre ville ou une autre période." : "Revenez bientôt : de nouveaux événements arrivent."}
          />
        ) : (
          <>
            <div className={CARD_GRID}>
              {items.map((ev, i) => (
                <EventCard key={ev.slug} ev={ev} priority={i < 2} />
              ))}
            </div>
            {cursor && (
              <div className="mt-8 flex justify-center">
                <Button variant="secondary" size="lg" onClick={loadMore} loading={loadingMore}>
                  Voir plus
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
