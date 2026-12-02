import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import type { OrganizerPublicDTO } from "@/types/contracts";
import { OrganizerView } from "./organizer-view";

async function fetchOrganizer(slug: string): Promise<OrganizerPublicDTO | null> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    // l'URL configurée prime : on n'appelle jamais un hôte fourni par la requête quand elle existe
    const base = process.env.NEXT_PUBLIC_APP_URL || (host ? `${proto}://${host}` : null);
    if (!base) return null;
    const res = await fetch(`${base}/api/public/organizers/${encodeURIComponent(slug)}`, { cache: "no-store", signal: AbortSignal.timeout(2500) });
    return res.ok ? ((await res.json()) as { organizer: OrganizerPublicDTO }).organizer : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: PageProps<"/o/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const o = await fetchOrganizer(slug);
  if (!o) return { title: "Organisateur" };
  const description = o.bio?.slice(0, 160) || `Les événements de ${o.name}${o.city ? ` à ${o.city}` : ""} : billets en ligne, paiement Wave.`;
  return {
    title: o.name,
    description,
    openGraph: { title: `${o.name} · MollyScan`, description, type: "profile", siteName: "MollyScan", locale: "fr_FR", ...(o.logoUrl ? { images: [{ url: o.logoUrl }] } : {}) },
    twitter: { card: "summary", title: o.name, description },
  };
}

export default function OrganizerPage({ params }: PageProps<"/o/[slug]">) {
  return (
    <Suspense fallback={null}>
      <OrganizerView params={params} />
    </Suspense>
  );
}
