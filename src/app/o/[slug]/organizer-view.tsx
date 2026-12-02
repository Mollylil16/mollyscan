"use client";

import { use } from "react";
import { Globe, MapPin } from "lucide-react";
import type { OrganizerLinks, OrganizerPublicDTO, PublicEventCardDTO } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { ButtonLink } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { PublicHeader } from "@/components/public-header";
import { WhatsAppIcon } from "@/components/brand";
import { CARD_GRID, EventCard } from "@/components/catalog/event-card";

type Data = { organizer: OrganizerPublicDTO; upcoming: PublicEventCardDTO[]; past: PublicEventCardDTO[] };

/** N'accepte que des liens http(s) : un lien saisi par l'organisateur ne doit jamais exécuter de script. */
function safeUrl(u: string | null | undefined, prefix?: string): string | null {
  if (!u) return null;
  const v = u.trim();
  if (/^https?:\/\//i.test(v)) return v;
  if (prefix && /^[\w.@-]+$/.test(v.replace(/^@/, ""))) return prefix + v.replace(/^@/, "");
  return null;
}

function Links({ links }: { links: OrganizerLinks }) {
  const items = [
    { label: "Facebook", href: safeUrl(links.facebook, "https://facebook.com/") },
    { label: "Instagram", href: safeUrl(links.instagram, "https://instagram.com/") },
    { label: "TikTok", href: safeUrl(links.tiktok, "https://www.tiktok.com/@") },
    { label: "Site web", href: safeUrl(links.website) },
  ].filter((i): i is { label: string; href: string } => !!i.href);
  const wa = links.whatsapp?.replace(/\D/g, "");
  if (!items.length && !wa) return null;
  return (
    <div className="mt-5 flex flex-wrap justify-center gap-2">
      {wa && (
        <ButtonLink href={`https://wa.me/${wa}`} external variant="whatsapp">
          <WhatsAppIcon />
          WhatsApp
        </ButtonLink>
      )}
      {items.map((i) => (
        <ButtonLink key={i.label} href={i.href} external variant="secondary">
          <Globe className="size-4" aria-hidden />
          {i.label}
        </ButtonLink>
      ))}
    </div>
  );
}

export function OrganizerView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data, error, loading, reload } = useApi<Data>(`/api/public/organizers/${encodeURIComponent(slug)}`);

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div aria-hidden className="aurora pointer-events-none absolute inset-x-0 top-0 h-[520px]" />
      <PublicHeader />
      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-4 sm:px-6">
        {loading && !data ? (
          <div className="flex flex-col items-center gap-3" aria-busy>
            <Skeleton className="size-24 rounded-full" />
            <Skeleton className="h-8 w-56" />
          </div>
        ) : !data ? (
          <ErrorState
            className="mt-10"
            message={error?.status === 404 ? "Cette structure est introuvable." : (error?.message ?? "Page indisponible.")}
            onRetry={error?.status === 404 ? undefined : () => reload()}
          />
        ) : (
          <>
            <section className="flex flex-col items-center text-center">
              {data.organizer.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- logo public
                <img src={data.organizer.logoUrl} alt={`Logo ${data.organizer.name}`} className="size-24 rounded-full object-cover ring-4 ring-surface-2 sm:size-28" />
              ) : (
                <span className="inline-flex size-24 items-center justify-center rounded-full bg-signature font-display text-4xl font-extrabold text-white" aria-hidden>
                  {data.organizer.name.slice(0, 1).toUpperCase()}
                </span>
              )}
              <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{data.organizer.name}</h1>
              {data.organizer.city && (
                <p className="mt-1 flex items-center gap-1.5 text-muted">
                  <MapPin className="size-4" aria-hidden /> {data.organizer.city}
                </p>
              )}
              {data.organizer.bio && <p className="mt-3 max-w-xl whitespace-pre-line leading-relaxed text-fg/90">{data.organizer.bio}</p>}
              <Links links={data.organizer.links ?? {}} />
            </section>

            <section className="mt-12" aria-labelledby="a-venir">
              <h2 id="a-venir" className="font-display text-2xl font-bold">
                À venir
              </h2>
              {data.upcoming.length === 0 ? (
                <p className="mt-4 rounded-2xl bg-surface px-4 py-6 text-center text-muted">Aucun événement annoncé pour l&apos;instant.</p>
              ) : (
                <div className={`mt-5 ${CARD_GRID}`}>
                  {data.upcoming.map((ev, i) => (
                    <EventCard key={ev.slug} ev={ev} priority={i < 2} />
                  ))}
                </div>
              )}
            </section>

            {data.past.length > 0 && (
              <section className="mt-12 opacity-80" aria-labelledby="passes">
                <h2 id="passes" className="font-display text-2xl font-bold">
                  Événements passés
                </h2>
                <div className={`mt-5 ${CARD_GRID}`}>
                  {data.past.map((ev) => (
                    <EventCard key={ev.slug} ev={ev} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
