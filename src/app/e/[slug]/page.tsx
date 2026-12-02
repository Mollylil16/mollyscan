import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import type { PublicEventDTO } from "@/types/contracts";
import { formatEventDate } from "@/lib/format";
import { ShopView, ShopSkeleton } from "./shop-view";

export const viewport: Viewport = { themeColor: "#0B0B12" };

/** Lecture légère de l'événement pour l'aperçu WhatsApp. Échec silencieux. */
async function fetchEvent(slug: string): Promise<PublicEventDTO | null> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    // l'URL configurée prime : on n'appelle jamais un hôte fourni par la requête quand elle existe
    const base = process.env.NEXT_PUBLIC_APP_URL || (host ? `${proto}://${host}` : null);
    if (!base) return null;
    const res = await fetch(`${base}/api/public/events/${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });
    return res.ok ? ((await res.json()) as PublicEventDTO) : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: PageProps<"/e/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const ev = await fetchEvent(slug);
  if (!ev) return { title: "Billetterie", description: "Achetez vos billets en ligne, paiement Wave." };
  const from = ev.types.length ? Math.min(...ev.types.map((t) => t.price)) : null;
  const title = `${ev.name} · Billets`;
  const description = `${formatEventDate(ev.startsAt)} · ${ev.venue}.${from ? ` À partir de ${new Intl.NumberFormat("fr-FR").format(from).replace(/ | /g, " ")} FCFA.` : ""} Paiement Wave, billet par WhatsApp.`;
  const image = ev.posterUrl ?? ev.ticketBgUrl;
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: "MollyScan", locale: "fr_FR", ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
  };
}

export default function EventShopPage({ params }: PageProps<"/e/[slug]">) {
  return (
    <Suspense fallback={<ShopSkeleton />}>
      <ShopView params={params} />
    </Suspense>
  );
}
