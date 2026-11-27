"use client";

import { use, useState } from "react";
import { CalendarDays, Download, FileStack, MapPin, Scissors, StretchHorizontal, Ticket } from "lucide-react";
import { useApi } from "@/lib/client/hooks";
import { downloadFile, errorMessage } from "@/lib/client/api";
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
};

const nf = new Intl.NumberFormat("fr-FR");

export function PrintView({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const toast = useToast();
  const { data, error, loading, reload } = useApi<PrintInfo>(`/api/print/${encodeURIComponent(token)}`);
  const [busy, setBusy] = useState<"a4" | "single" | null>(null);

  async function dl(layout: "a4" | "single") {
    setBusy(layout);
    try {
      await downloadFile(`/api/print/${encodeURIComponent(token)}/pdf?layout=${layout}`, `tickets-${layout}.pdf`);
      toast.success("PDF téléchargé.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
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
              error?.status === 404 || error?.status === 410 || error?.status === 401
                ? "Ce lien d'impression a expiré ou n'est plus valide. Demandez un nouveau lien à l'organisateur."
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

            <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Téléchargements">
              <div className="flex flex-col rounded-3xl border border-line bg-surface p-5">
                <FileStack className="size-7 text-accent" aria-hidden />
                <h3 className="mt-3 font-semibold">A4 · 2 tickets par page</h3>
                <p className="mt-1 flex-1 text-sm text-muted">
                  Avec traits de coupe. {nf.format(Math.ceil(data.totalTickets / 2))} pages environ.
                </p>
                <Button className="mt-4" size="lg" block onClick={() => dl("a4")} loading={busy === "a4"} disabled={busy !== null}>
                  <Download className="size-5" aria-hidden />
                  PDF A4
                </Button>
              </div>
              <div className="flex flex-col rounded-3xl border border-line bg-surface p-5">
                <StretchHorizontal className="size-7 rotate-90 text-accent" aria-hidden />
                <h3 className="mt-3 font-semibold">Unitaire 9:16 (90 × 160 mm)</h3>
                <p className="mt-1 flex-1 text-sm text-muted">Un ticket par page, pour une imprimante numérique ou un massicot.</p>
                <Button className="mt-4" size="lg" variant="secondary" block onClick={() => dl("single")} loading={busy === "single"} disabled={busy !== null}>
                  <Download className="size-5" aria-hidden />
                  PDF unitaire
                </Button>
              </div>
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
