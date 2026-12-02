import "server-only";

import { normalizePhone, ORDER_TTL_HOURS } from "@/lib/format";
import type {
  OrganizerCardDTO,
  OrganizerLinks,
  OrganizerProfileDTO,
  OrganizerPublicDTO,
  PublicEventCardDTO,
  UpdateProfileInput,
} from "@/types/contracts";
import { admin, signPaths } from "./db";
import { env } from "./env";
import { badRequest, conflict, dbError, notFound } from "./http";

/**
 * Vitrine publique : catalogue (événements publiés, vente en ligne active, listés, à venir), page de
 * structure (/o/:slug) et profil public. Jamais de téléphone ni d'e-mail d'organisateur.
 * Fuseau : Africa/Abidjan = UTC sans heure d'été, les bornes se calculent donc en UTC.
 */

export type CatalogWhen = "all" | "weekend" | "month";
const PAGE = 24;

/**
 * Fenêtre de dates d'un filtre.
 *  - weekend : du vendredi 18 h au dimanche 23 h 59 (heure d'Abidjan) ; pendant le week-end, celui en cours ;
 *  - month : les 30 prochains jours.
 * `to` est exclusif. null = pas de borne (« à venir » est toujours imposé par la requête SQL).
 */
export function whenWindow(when: CatalogWhen, now = new Date()): { from: Date | null; to: Date | null } {
  if (when === "month") return { from: null, to: new Date(now.getTime() + 30 * 86_400_000) };
  if (when !== "weekend") return { from: null, to: null };
  const day = now.getUTCDay(); // 0 dim … 5 ven, 6 sam
  const offsetToFriday = day === 6 ? -1 : day === 0 ? -2 : 5 - day;
  const friday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetToFriday, 18);
  const mondayMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetToFriday + 3);
  return { from: new Date(friday), to: new Date(mondayMidnight) };
}

const LINK_KEYS = ["facebook", "instagram", "tiktok", "website"] as const;

/**
 * Liens du profil : URL http(s) pour les réseaux et le site (schéma https:// ajouté si absent ;
 * tout autre schéma, ex. javascript:, est refusé), chiffres pour WhatsApp. Vide/null → lien retiré.
 */
export function normalizeLinks(input: OrganizerLinks): OrganizerLinks {
  const out: OrganizerLinks = {};
  for (const key of LINK_KEYS) {
    const raw = input[key]?.trim();
    if (!raw) continue;
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    let url: URL;
    try {
      url = new URL(withScheme);
    } catch {
      throw badRequest(`Lien ${key} invalide.`, "invalid_link");
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || withScheme.length > 300) {
      throw badRequest(`Lien ${key} invalide : adresse http(s) attendue.`, "invalid_link");
    }
    out[key] = url.toString();
  }
  const wa = input.whatsapp?.trim();
  if (wa) {
    const digits = normalizePhone(wa);
    if (!/^[0-9]{8,15}$/.test(digits)) throw badRequest("Numéro WhatsApp invalide.", "invalid_link");
    out.whatsapp = digits;
  }
  return out;
}

export function encodeCursor(startsAt: string, id: string): string {
  return Buffer.from(`${startsAt}|${id}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): { startsAt: string; id: string } | null {
  const [startsAt, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  if (!startsAt || !id || Number.isNaN(Date.parse(startsAt)) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { startsAt, id };
}

// ---------- Cartes ----------

interface CardRow {
  id: string;
  slug: string;
  name: string;
  venue: string;
  city: string | null;
  starts_at: string;
  poster_path: string | null;
  org_slug: string;
  org_name: string;
  org_logo_path: string | null;
  from_price: number | null;
  sold_out: boolean;
}

async function fetchCards(args: {
  q?: string | null;
  city?: string | null;
  from?: Date | null;
  to?: Date | null;
  organizerId?: string | null;
  past?: boolean;
  cursor?: { startsAt: string; id: string } | null;
  limit: number;
}): Promise<CardRow[]> {
  const { data, error } = await admin().rpc("catalog_events", {
    p_q: args.q || null,
    p_city: args.city || null,
    p_from: args.from?.toISOString() ?? null,
    p_to: args.to?.toISOString() ?? null,
    p_organizer_id: args.organizerId ?? null,
    p_past: args.past ?? false,
    p_cursor_starts: args.cursor?.startsAt ?? null,
    p_cursor_id: args.cursor?.id ?? null,
    p_limit: args.limit,
    p_ttl_hours: ORDER_TTL_HOURS,
  });
  if (error) dbError("catalog_events", error);
  return (data ?? []) as CardRow[];
}

async function toCards(rows: CardRow[]): Promise<PublicEventCardDTO[]> {
  const urls = await signPaths(rows.flatMap((r) => [r.poster_path, r.org_logo_path]));
  return rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    venue: r.venue,
    city: r.city,
    startsAt: r.starts_at,
    posterUrl: r.poster_path ? (urls.get(r.poster_path) ?? null) : null,
    fromPrice: r.from_price,
    soldOut: r.sold_out,
    organizer: { slug: r.org_slug, name: r.org_name, logoUrl: r.org_logo_path ? (urls.get(r.org_logo_path) ?? null) : null },
  }));
}

export async function getCatalog(input: { q?: string; city?: string; when: CatalogWhen; cursor?: string }) {
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  if (input.cursor && !cursor) throw badRequest("Curseur invalide.", "validation_error");
  const { from, to } = whenWindow(input.when);
  const [rows, citiesRes] = await Promise.all([
    fetchCards({ q: input.q, city: input.city, from, to, cursor, limit: PAGE + 1 }),
    admin().rpc("catalog_cities"),
  ]);
  if (citiesRes.error) dbError("catalog_cities", citiesRes.error);
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    items: await toCards(page),
    nextCursor: rows.length > PAGE && last ? encodeCursor(last.starts_at, last.id) : null,
    cities: ((citiesRes.data ?? []) as { city: string }[]).map((c) => c.city),
  };
}

// ---------- Structures ----------

interface OrganizerRow {
  id: string;
  slug: string;
  public_name: string | null;
  org_name: string | null;
  full_name: string;
  bio: string | null;
  city: string | null;
  logo_path: string | null;
  links: OrganizerLinks | null;
}
// jamais phone / email
const ORGANIZER_COLUMNS = "id, slug, public_name, org_name, full_name, bio, city, logo_path, links";

export function displayName(o: Pick<OrganizerRow, "public_name" | "org_name" | "full_name">): string {
  return o.public_name?.trim() || o.org_name?.trim() || o.full_name;
}

async function toPublicOrganizer(o: OrganizerRow): Promise<OrganizerPublicDTO> {
  const urls = await signPaths([o.logo_path]);
  return {
    slug: o.slug,
    name: displayName(o),
    logoUrl: o.logo_path ? (urls.get(o.logo_path) ?? null) : null,
    bio: o.bio,
    city: o.city,
    links: o.links ?? {},
  };
}

/** Carte organisateur d'un événement (page publique d'événement). */
export async function organizerCard(organizerId: string): Promise<OrganizerCardDTO | undefined> {
  const { data, error } = await admin().from("organizers").select(ORGANIZER_COLUMNS).eq("id", organizerId).maybeSingle<OrganizerRow>();
  if (error) dbError("organizerCard", error);
  if (!data) return undefined;
  const { slug, name, logoUrl } = await toPublicOrganizer(data);
  return { slug, name, logoUrl };
}

export async function getOrganizerPage(slug: string) {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) throw notFound("Structure introuvable.");
  const { data, error } = await admin().from("organizers").select(ORGANIZER_COLUMNS).eq("slug", slug).maybeSingle<OrganizerRow>();
  if (error) dbError("organizer_page", error);
  if (!data) throw notFound("Structure introuvable.");
  const [organizer, upcoming, past] = await Promise.all([
    toPublicOrganizer(data),
    fetchCards({ organizerId: data.id, limit: 100 }).then(toCards),
    fetchCards({ organizerId: data.id, past: true, limit: 12 }).then(toCards),
  ]);
  return { organizer, upcoming, past };
}

// ---------- Profil de l'organisateur connecté ----------

async function loadOwnOrganizer(userId: string): Promise<OrganizerRow> {
  const { data, error } = await admin().from("organizers").select(ORGANIZER_COLUMNS).eq("id", userId).maybeSingle<OrganizerRow>();
  if (error) dbError("profile:read", error);
  if (!data) throw notFound("Profil introuvable.");
  return data;
}

async function toProfile(o: OrganizerRow): Promise<OrganizerProfileDTO> {
  return { ...(await toPublicOrganizer(o)), publicUrl: `${env.appUrl()}/o/${o.slug}` };
}

export async function getProfile(userId: string): Promise<OrganizerProfileDTO> {
  return toProfile(await loadOwnOrganizer(userId));
}

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<OrganizerProfileDTO> {
  const patch: Record<string, unknown> = {};
  if (input.publicName !== undefined) patch.public_name = input.publicName?.trim() || null;
  if (input.bio !== undefined) patch.bio = input.bio?.trim() || null;
  if (input.city !== undefined) patch.city = input.city?.trim() || null;
  if (input.links !== undefined) patch.links = normalizeLinks(input.links);
  if (input.slug !== undefined) patch.slug = input.slug;
  if (input.logoPath !== undefined) {
    if (input.logoPath !== null) {
      const prefix = `${userId}/profile/`;
      if (!input.logoPath.startsWith(prefix)) throw badRequest(`Le logo doit être déposé sous « ${prefix} ».`, "invalid_path");
      const { data: exists } = await admin().storage.from("posters").exists(input.logoPath);
      if (!exists) throw badRequest("Logo introuvable dans le stockage. Relancez l'envoi.", "file_missing");
    }
    patch.logo_path = input.logoPath;
  }
  if (Object.keys(patch).length) {
    const { error } = await admin().from("organizers").update(patch).eq("id", userId);
    if (error) {
      if (error.code === "23505") throw conflict("Cette adresse de page est déjà prise.", "slug_taken");
      dbError("profile:update", error);
    }
  }
  return getProfile(userId);
}
