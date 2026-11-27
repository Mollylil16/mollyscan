import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import type { PublicTicketDTO } from "@/types/contracts";
import { formatEventDate } from "@/lib/format";
import { TicketView, TicketViewSkeleton } from "./ticket-view";

export const viewport: Viewport = { themeColor: "#0B0B12" };

/** Lecture légère du ticket pour l'aperçu WhatsApp (titre + description). Échec silencieux. */
async function fetchTicketForMeta(code: string): Promise<PublicTicketDTO | null> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    // l'URL configurée prime : on n'appelle jamais un hôte fourni par la requête quand elle existe
    const base = process.env.NEXT_PUBLIC_APP_URL || (host ? `${proto}://${host}` : null);
    if (!base) return null;
    const res = await fetch(`${base}/api/tickets/${encodeURIComponent(code)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicTicketDTO;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: PageProps<"/t/[code]">): Promise<Metadata> {
  const { code } = await params;
  const t = await fetchTicketForMeta(code);
  const robots = { index: false, follow: false };
  if (!t) {
    return {
      title: "Votre ticket",
      description: "Ticket numérique MollyScan : présentez le QR code à l'entrée.",
      robots,
      openGraph: { title: "Votre ticket · MollyScan", description: "Présentez le QR code à l'entrée." },
    };
  }
  const kind = t.kind === "invite" ? "Invitation" : `Ticket ${t.typeName}`;
  const title = `${kind} · ${t.event.name}`;
  const description = `${formatEventDate(t.event.startsAt)} · ${t.event.venue}. Présentez ce QR code à l'entrée.`;
  return {
    title,
    description,
    robots,
    openGraph: { title, description, type: "website", siteName: "MollyScan", locale: "fr_FR" },
    twitter: { card: "summary", title, description },
  };
}

export default function TicketPage({ params }: PageProps<"/t/[code]">) {
  return (
    <Suspense fallback={<TicketViewSkeleton />}>
      <TicketView params={params} />
    </Suspense>
  );
}
