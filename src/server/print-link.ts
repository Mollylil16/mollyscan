import "server-only";

import { MAX_PRINT_DOWNLOADS } from "@/lib/format";
import type { PrintLinkDTO } from "@/types/contracts";
import { hashPrintToken, isPrintToken } from "./crypto";
import { admin } from "./db";
import { dbError, HttpError, notFound } from "./http";
import { rateLimit } from "./rate-limit";
import { EVENT_COLUMNS, type EventRow } from "./rows";

/**
 * Liens imprimeur (sans compte).
 *  - jeton inconnu → 404 ; révoqué → 410 print_link_revoked ; expiré → 410 print_link_expired ;
 *    quota épuisé → 410 print_link_exhausted.
 *  - quota : max_downloads = MAX_PRINT_DOWNLOADS × nombre de parties au moment de la création
 *    (budget global du lien, toutes parties et mises en page confondues).
 *  - débit : 60 consultations et 10 téléchargements par minute et par jeton.
 */

export const PRINT_LINK_DEFAULT_HOURS = 24;
export const PRINT_LINK_MAX_HOURS = 72;

interface PrintLinkRow {
  id: string;
  event_id: string;
  expires_at: string;
  revoked_at: string | null;
  max_downloads: number;
  created_at: string;
}

const LINK_COLUMNS = "id, event_id, expires_at, revoked_at, max_downloads, created_at";

const gone = (code: string, message: string) => new HttpError(410, code, message);
export const PRINT_LINK_ERRORS = {
  not_found: () => notFound("Lien d'impression invalide.", "print_link_invalid"),
  revoked: () => gone("print_link_revoked", "Ce lien d'impression a été révoqué par l'organisateur."),
  expired: () => gone("print_link_expired", "Ce lien d'impression a expiré. Demandez-en un nouveau à l'organisateur."),
  exhausted: () =>
    gone("print_link_exhausted", "Nombre maximal de téléchargements atteint pour ce lien. Demandez-en un nouveau."),
};

function bucketOf(token: string) {
  // empreinte tronquée : jamais le jeton en clair dans la base
  return hashPrintToken(token).slice(0, 32);
}

export async function limitPrintRate(token: string, kind: "info" | "pdf"): Promise<void> {
  if (!isPrintToken(token)) throw PRINT_LINK_ERRORS.not_found();
  await rateLimit(`print:${kind}:${bucketOf(token)}`, kind === "pdf" ? 10 : 60, 60);
}

/** Lien valide (ni révoqué ni expiré) → événement et téléchargements restants. */
export async function resolvePrintLink(token: string): Promise<{ event: EventRow; downloadsLeft: number }> {
  if (!isPrintToken(token)) throw PRINT_LINK_ERRORS.not_found();
  const { data, error } = await admin()
    .from("print_links")
    .select(LINK_COLUMNS)
    .eq("token_hash", hashPrintToken(token))
    .maybeSingle<PrintLinkRow>();
  if (error) dbError("print_link", error);
  if (!data) throw PRINT_LINK_ERRORS.not_found();
  if (data.revoked_at) throw PRINT_LINK_ERRORS.revoked();
  if (new Date(data.expires_at).getTime() <= Date.now()) throw PRINT_LINK_ERRORS.expired();

  const [{ data: event, error: eventError }, { count, error: countError }] = await Promise.all([
    admin().from("events").select(EVENT_COLUMNS).eq("id", data.event_id).maybeSingle<EventRow>(),
    admin().from("print_downloads").select("id", { count: "exact", head: true }).eq("link_id", data.id),
  ]);
  if (eventError) dbError("print_link:event", eventError);
  if (countError) dbError("print_link:downloads", countError);
  if (!event) throw PRINT_LINK_ERRORS.not_found();
  return { event, downloadsLeft: Math.max(0, data.max_downloads - (count ?? 0)) };
}

/** Décompte atomique d'un téléchargement (révocation, expiration et quota revérifiés sous verrou). */
export async function registerPrintDownload(
  token: string,
  meta: { ip: string; userAgent: string | null; layout: "a4" | "single"; part: number },
): Promise<number> {
  const { data, error } = await admin().rpc("register_print_download", {
    p_token_hash: hashPrintToken(token),
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
    p_layout: meta.layout,
    p_part: meta.part,
  });
  if (error) dbError("register_print_download", error);
  const res = data as { error?: keyof typeof PRINT_LINK_ERRORS; downloadsLeft?: number };
  if (res.error) throw (PRINT_LINK_ERRORS[res.error] ?? PRINT_LINK_ERRORS.not_found)();
  return res.downloadsLeft ?? 0;
}

/** Expiration demandée (défaut 24 h, max 72 h), toujours plafonnée au début de l'événement. */
export function printLinkExpiry(startsAt: string, hours: number | undefined, now = Date.now()): Date {
  const start = new Date(startsAt).getTime();
  if (start <= now) {
    throw new HttpError(400, "event_started", "L'événement a commencé : plus de lien d'impression possible.");
  }
  const h = Math.min(hours ?? PRINT_LINK_DEFAULT_HOURS, PRINT_LINK_MAX_HOURS);
  return new Date(Math.min(now + h * 3600_000, start));
}

export function maxDownloadsFor(partCount: number): number {
  return MAX_PRINT_DOWNLOADS * Math.max(1, partCount);
}

/** Liens d'un événement, avec nombre et date du dernier téléchargement. */
export async function listPrintLinks(eventId: string): Promise<PrintLinkDTO[]> {
  const { data, error } = await admin()
    .from("print_links")
    .select(LINK_COLUMNS)
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) dbError("print_links:list", error);
  const links = (data ?? []) as PrintLinkRow[];
  const stats = new Map<string, { n: number; last: string | null }>();
  if (links.length) {
    const { data: dl, error: dlError } = await admin()
      .from("print_downloads")
      .select("link_id, created_at")
      .in(
        "link_id",
        links.map((l) => l.id),
      )
      .order("created_at", { ascending: false })
      .limit(5000);
    if (dlError) dbError("print_links:downloads", dlError);
    for (const d of (dl ?? []) as { link_id: string; created_at: string }[]) {
      const s = stats.get(d.link_id) ?? { n: 0, last: d.created_at };
      s.n++;
      stats.set(d.link_id, s);
    }
  }
  return links.map((l) => toPrintLinkDTO(l, stats.get(l.id)));
}

export function toPrintLinkDTO(l: PrintLinkRow, s?: { n: number; last: string | null }): PrintLinkDTO {
  return {
    id: l.id,
    createdAt: l.created_at,
    expiresAt: l.expires_at,
    revokedAt: l.revoked_at,
    downloads: s?.n ?? 0,
    maxDownloads: l.max_downloads,
    lastDownloadAt: s?.last ?? null,
  };
}

export { LINK_COLUMNS as PRINT_LINK_COLUMNS, type PrintLinkRow };
