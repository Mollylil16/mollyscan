"use client";

import { use, useState } from "react";
import { CalendarDays, FileStack, MapPin, Scissors, StretchHorizontal, Ticket } from "lucide-react";
import type { PrintInfoDTO } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { ApiClientError, downloadFile, errorMessage } from "@/lib/client/api";
import { formatEventDate } from "@/lib/format";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { ThemeToggle } from "@/components/theme-toggle";
import { useToast } from "@/components/ui/toast";

type PrintInfo = {
  event: { name: string; venue: string; startsAt: string };
  totalTickets: number;
  byType: { name: string; count: number }[];
  parts: PrintInfoDTO["parts"];
  downloadsLeft: number;
};

const nf = new Intl.NumberFormat("fr-FR");

export function PrintView({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const toast = useToast();
  const { data, error, loading, reload } = useApi<PrintInfo>(`/api/print/${encodeURIComponent(token)}`);
  const [busy, setBusy] = useState<string | null>(null);

  async function dl(layout: "a4" | "single", part: number) {
    setBusy(`${layout}-${part}`);
    try {
      await downloadFile(`/api/print/${encodeURIComponent(token)}/pdf?layout=${layout}&part=${part}`, `tickets-${layout}-partie-${part}.pdf`);
      toast.success("PDF téléchargé.");
    } catch (e) {
      toast.error(
        e instanceof ApiClientError && e.status === 410
          ? "Ce lien est révoqué ou n'a plus de téléchargements disponibles. Demandez un nouveau lien à l'organisateur."
          : errorMessage(e),
      );
    } finally {
      setBusy(null);
      void reload(true);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <header className="relative z-10 mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
        <Logo href={null} />
        <ThemeToggle />
      </header>
      <main className="relative z-10 mx-auto w-full max-w-3xl flex-1 px-4 pb-16 pt-4 sm:px-6">
        {loading && !data ? (
          <div className="space-y-4" aria-busy>
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-40 rounded-3xl" />
          </div>
        ) : error || !data ? (
          <ErrorState
            className="mt-10"
            message={
              error?.status === 410
                ? "Ce lien a été révoqué ou ses téléchargements sont épuisés. Demandez un nouveau lien à l'organisateur."
                : error?.status === 404 || error?.status === 401
                  ? "Ce lien d'impression a expiré ou n'existe pas. Demandez un nouveau lien à l'organisateur."
                  : (error?.message ?? "Lien indisponible.")
            }
            onRetry={error?.isNetwork ? () => reload() : undefined}
          />
        ) : (
          <>
            <p className="text-sm font-semibold uppercase tracking-widest text-accent">Espace imprimeur</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">{data.event.name}</h1>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-muted">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4" aria-hidden /> {formatEventDate(data.event.startsAt)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden /> {data.event.venue}
              </span>
            </p>

            <section className="mt-8 rounded-3xl border border-line bg-surface p-5 sm:p-6" aria-labelledby="qte">
              <div className="flex items-baseline justify-between">
                <h2 id="qte" className="font-display text-lg font-bold">
                  Tickets à imprimer
                </h2>
                <p className="font-display text-2xl font-extrabold tabular">{nf.format(data.totalTickets)}</p>
              </div>
              <ul className="mt-3 divide-y divide-line">
                {data.byType.map((t) => (
                  <li key={t.name} className="flex justify-between py-2.5">
                    <span className="flex items-center gap-2">
                      <Ticket className="size-4 text-subtle" aria-hidden />
                      {t.name}
                    </span>
                    <span className="font-semibold tabular">{nf.format(t.count)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-6" aria-labelledby="dl">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="dl" className="font-display text-lg font-bold">
                  Fichiers à télécharger
                </h2>
                <p className={`text-sm font-semibold ${data.downloadsLeft > 0 ? "text-muted" : "text-danger"}`} aria-live="polite">
                  {data.downloadsLeft > 0
                    ? `${data.downloadsLeft} téléchargement${data.downloadsLeft > 1 ? "s" : ""} restant${data.downloadsLeft > 1 ? "s" : ""}`
                    : "Plus aucun téléchargement disponible"}
                </p>
              </div>
              <ul className="mt-3 space-y-3">
                {(data.parts ?? []).map((p) => (
                  <li key={p.part} className="rounded-3xl border border-line bg-surface p-4 sm:p-5">
                    <p className="font-semibold">
                      {data.parts.length === 1 ? "Tous les tickets" : `Partie ${p.part}`} — N° {nf.format(p.fromSerial)} à {nf.format(p.toSerial)}
                    </p>
                    <p className="text-sm text-subtle">
                      {nf.format(p.count)} tickets · A4 : {nf.format(Math.ceil(p.count / 2))} pages
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <Button size="lg" onClick={() => dl("a4", p.part)} loading={busy === `a4-${p.part}`} disabled={busy !== null || data.downloadsLeft <= 0}>
                        <FileStack className="size-5" aria-hidden />
                        PDF A4 · 2 par page
                      </Button>
                      <Button size="lg" variant="secondary" onClick={() => dl("single", p.part)} loading={busy === `single-${p.part}`} disabled={busy !== null || data.downloadsLeft <= 0}>
                        <StretchHorizontal className="size-5 rotate-90" aria-hidden />
                        Unitaire 9:16 (90 × 160 mm)
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-subtle">Chaque fichier téléchargé compte pour un téléchargement. Les tickets déjà utilisés ou annulés sont exclus.</p>
            </section>

            <section className="mt-6 rounded-3xl bg-surface-2 p-5 sm:p-6" aria-labelledby="conseils">
              <h2 id="conseils" className="flex items-center gap-2 font-display text-lg font-bold">
                <Scissors className="size-5" aria-hidden /> Conseils d&apos;impression
              </h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-muted">
                <li>
                  Imprimez à l&apos;<strong className="text-fg">échelle 100 %</strong> (« taille réelle »), jamais « ajuster à la page ».
                </li>
                <li>Papier conseillé : couché mat ou brillant 170 à 250 g/m² pour une bonne tenue.</li>
                <li>Coupez sur les traits de coupe, sans rogner le QR ni le code imprimé dessous.</li>
                <li>Ne réimprimez pas un ticket en double : chaque QR ne passe qu&apos;une fois au portail.</li>
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
