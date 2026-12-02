import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicHeader } from "@/components/public-header";
import { CARD_GRID, EventCardSkeleton } from "@/components/catalog/event-card";
import { CatalogView } from "./catalog-view";

export const metadata: Metadata = {
  title: "Événements à venir",
  description: "Concerts, soirées, festivals : achetez vos billets en ligne, paiement Wave, billet reçu sur WhatsApp.",
  openGraph: {
    title: "Événements à venir · MollyScan",
    description: "Concerts, soirées, festivals : achetez vos billets en ligne, paiement Wave, billet reçu sur WhatsApp.",
    type: "website",
    siteName: "MollyScan",
    locale: "fr_FR",
  },
};

export default function EvenementsPage() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div aria-hidden className="aurora pointer-events-none absolute inset-x-0 top-0 h-[600px]" />
      <PublicHeader />
      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-4 sm:px-6">
        <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">
          Les sorties <span className="text-signature">à ne pas rater</span>
        </h1>
        <p className="mt-2 text-muted">Billets en ligne, paiement Wave, billet reçu sur WhatsApp.</p>
        <Suspense
          fallback={
            <div className={`mt-8 ${CARD_GRID}`}>
              {[0, 1, 2, 3].map((i) => (
                <EventCardSkeleton key={i} />
              ))}
            </div>
          }
        >
          <CatalogView />
        </Suspense>
      </main>
    </div>
  );
}
