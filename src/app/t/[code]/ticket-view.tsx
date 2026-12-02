"use client";

import { use, useEffect, useState } from "react";
import type { PublicTicketDTO } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { loadRemoteImage } from "@/lib/client/ticket-canvas";
import { Logo } from "@/components/brand";
import { ErrorState } from "@/components/ui/misc";
import { TicketCard } from "@/components/ticket/ticket-card";
import { creaOf } from "@/components/event-wizard/creative-picker";

type Bg = Awaited<ReturnType<typeof loadRemoteImage>> | null;

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="force-dark relative flex min-h-dvh flex-col bg-bg text-fg">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <header className="relative z-10 flex justify-center px-4 py-3">
        <Logo href="/" />
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-12">{children}</main>
    </div>
  );
}

export function TicketViewSkeleton() {
  return (
    <Shell>
      <div className="skeleton mx-auto mt-4 aspect-[16/9] w-full rounded-2xl" aria-hidden />
    </Shell>
  );
}


export function TicketView({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const { data: t, error, loading, reload } = useApi<PublicTicketDTO>(`/api/tickets/${encodeURIComponent(code)}`);
  const [bg, setBg] = useState<Bg | undefined>(undefined);
  const bgUrl = (t && (creaOf(t).ticketBgUrl ?? t.event.ticketBgUrl)) ?? null;
  const hasTicket = !!t;

  useEffect(() => {
    if (!hasTicket) return;
    let alive = true;
    if (bgUrl) {
      loadRemoteImage(bgUrl)
        .then((b) => alive && setBg(b))
        .catch(() => alive && setBg(null));
    } else queueMicrotask(() => alive && setBg(null));
    return () => {
      alive = false;
    };
  }, [bgUrl, hasTicket]);

  if (loading && !t) return <TicketViewSkeleton />;
  if (error || !t) {
    const notFound = error?.status === 404;
    return (
      <Shell>
        <ErrorState
          className="mt-10"
          message={notFound ? "Ticket introuvable. Vérifiez le lien reçu ou contactez l'organisateur." : (error?.message ?? "Ticket indisponible.")}
          onRetry={notFound ? undefined : () => reload()}
        />
      </Shell>
    );
  }

  return (
    <Shell>
      <TicketCard t={t} bg={bg} />
    </Shell>
  );
}
