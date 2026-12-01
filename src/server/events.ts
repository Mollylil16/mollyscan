import "server-only";

import { z } from "zod";
import { DEFAULT_TYPE_COLORS, INVITE_COLOR } from "@/lib/ticket-layout";
import type { EventDTO, TicketTypeDTO } from "@/types/contracts";
import { admin, fetchAll, signPaths } from "./db";
import { dbError } from "./http";
import { TICKET_TYPE_COLUMNS, type EventRow, type TicketTypeRow } from "./rows";

// Messages d'erreur de validation en français.
z.config(z.locales.fr());

export const MAX_TICKETS_PER_EVENT = 10_000;
export const MAX_TICKETS_PER_TYPE = 5_000;

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Couleur hexadécimale attendue (#RRGGBB).");

const ticketTypeInput = z
  .object({
    name: z.string().trim().min(1).max(40),
    kind: z.enum(["paid", "invite"]),
    price: z.number().int().positive().max(100_000_000).nullable(),
    quantity: z.number().int().min(1).max(MAX_TICKETS_PER_TYPE),
    color: hexColor.optional(),
  })
  .superRefine((t, ctx) => {
    if (t.kind === "paid" && t.price === null) {
      ctx.addIssue({ code: "custom", path: ["price"], message: "Prix requis pour une catégorie payante." });
    }
    if (t.kind === "invite" && t.price !== null) {
      ctx.addIssue({ code: "custom", path: ["price"], message: "Une invitation n'a pas de prix." });
    }
  });

const ticketTypesInput = z
  .array(ticketTypeInput)
  .min(1, "Au moins une catégorie de ticket.")
  .max(20)
  .refine((types) => types.reduce((n, t) => n + t.quantity, 0) <= MAX_TICKETS_PER_EVENT, {
    message: `${MAX_TICKETS_PER_EVENT} tickets au maximum par événement.`,
  });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : v === undefined ? undefined : null));

/** Numéro Wave : on garde les chiffres (« 07 05 01 95 09 » → « 0705019509 »), 8 à 15. null => défaut. */
const waveNumberInput = z
  .string()
  .max(32)
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null ? null : v.replace(/\D/g, "") || null))
  .refine((v) => v == null || /^[0-9]{8,15}$/.test(v), "Numéro Wave : 8 à 15 chiffres.");

const eventFields = {
  name: z.string().trim().min(2).max(120),
  venue: z.string().trim().min(2).max(160),
  startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v).toISOString()),
  description: optionalText(2000),
  allowResale: z.boolean(),
  resaleLimit: z.number().int().min(0).max(100_000).nullable().optional(),
  waveNumber: waveNumberInput,
  ticketTypes: ticketTypesInput,
};

export const createEventSchema = z.object({ ...eventFields, clientRef: z.uuid().optional() });
// clientRef n'a de sens qu'à la création : ignoré (retiré) en modification
export const updateEventSchema = z.object(eventFields).partial();

export type CreateEventParsed = z.infer<typeof createEventSchema>;

/** Catégories → lignes SQL (couleur par défaut, ordre d'affichage). */
export function ticketTypesToRows(types: CreateEventParsed["ticketTypes"]) {
  let paidIndex = 0;
  return types.map((t, i) => ({
    name: t.name,
    kind: t.kind,
    price: t.kind === "invite" ? null : t.price,
    quantity: t.quantity,
    color: (t.color ?? (t.kind === "invite" ? INVITE_COLOR : DEFAULT_TYPE_COLORS[paidIndex++ % DEFAULT_TYPE_COLORS.length])).toUpperCase(),
    sort: i,
  }));
}

export function toTicketTypeDTO(t: TicketTypeRow): TicketTypeDTO {
  return { id: t.id, name: t.name, kind: t.kind, price: t.price, quantity: t.quantity, color: t.color, sort: t.sort };
}

export async function loadTicketTypes(eventIds: string[]): Promise<Map<string, TicketTypeRow[]>> {
  const map = new Map<string, TicketTypeRow[]>();
  if (!eventIds.length) return map;
  const rows = await fetchAll<TicketTypeRow>("loadTicketTypes", (from, to) =>
    admin()
      .from("ticket_types")
      .select(TICKET_TYPE_COLUMNS)
      .in("event_id", eventIds)
      .order("sort")
      .order("created_at")
      .order("id")
      .range(from, to),
  );
  for (const row of rows) {
    const list = map.get(row.event_id) ?? [];
    list.push(row);
    map.set(row.event_id, list);
  }
  return map;
}

export function toEventDTO(row: EventRow, types: TicketTypeRow[], urls: Map<string, string>): EventDTO {
  return {
    id: row.id,
    name: row.name,
    venue: row.venue,
    startsAt: row.starts_at,
    description: row.description,
    status: row.status,
    allowResale: row.allow_resale,
    resaleLimit: row.resale_limit,
    waveNumber: row.wave_number,
    posterUrl: row.poster_path ? (urls.get(row.poster_path) ?? null) : null,
    ticketBgUrl: row.ticket_bg_path ? (urls.get(row.ticket_bg_path) ?? null) : null,
    ticketTypes: types.map(toTicketTypeDTO),
    createdAt: row.created_at,
  };
}

/** EventDTO complet (catégories + URLs signées) pour un ou plusieurs événements. */
export async function buildEventDTOs(rows: EventRow[]): Promise<EventDTO[]> {
  const [types, urls] = await Promise.all([
    loadTicketTypes(rows.map((r) => r.id)),
    signPaths(rows.flatMap((r) => [r.poster_path, r.ticket_bg_path])),
  ]);
  return rows.map((r) => toEventDTO(r, types.get(r.id) ?? [], urls));
}

export async function buildEventDTO(row: EventRow): Promise<EventDTO> {
  const [dto] = await buildEventDTOs([row]);
  return dto;
}

/** Progression agrégée (une requête SQL pour N événements). */
export async function loadProgress(
  eventIds: string[],
): Promise<Map<string, { issued: number; scanned: number; resold: number }>> {
  const map = new Map<string, { issued: number; scanned: number; resold: number }>();
  if (!eventIds.length) return map;
  const { data, error } = await admin().rpc("events_progress", { p_event_ids: eventIds });
  if (error) dbError("events_progress", error);
  for (const r of (data ?? []) as { event_id: string; issued: number; scanned: number; resold: number }[]) {
    map.set(r.event_id, { issued: r.issued, scanned: r.scanned, resold: r.resold });
  }
  return map;
}
