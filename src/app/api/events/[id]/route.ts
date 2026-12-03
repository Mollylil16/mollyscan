import type { NextRequest } from "next/server";
import { requireEventOwner } from "@/server/auth";
import { admin, POSTERS_BUCKET } from "@/server/db";
import { buildEventDTO, ticketTypesToRows, updateEventSchema } from "@/server/events";
import { assertSameOrigin, conflict, dbError, handle, json, readJson } from "@/server/http";
import { EVENT_COLUMNS, type EventRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/events/:id -> { event: EventDTO }
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  return json({ event: await buildEventDTO(event) });
});

// PATCH /api/events/:id -> { event: EventDTO }  (catégories modifiables en brouillon uniquement)
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const input = await readJson(req, updateEventSchema);

  if (input.ticketTypes && event.status !== "draft") {
    throw conflict("Les catégories ne sont plus modifiables après la génération des tickets.", "ticket_types_frozen");
  }

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.venue !== undefined) patch.venue = input.venue;
  if (input.startsAt !== undefined) patch.starts_at = input.startsAt;
  if (input.description !== undefined) patch.description = input.description;
  if (input.allowResale !== undefined) patch.allow_resale = input.allowResale;
  if (input.resaleLimit !== undefined) patch.resale_limit = input.resaleLimit;
  if (input.waveNumber !== undefined) patch.wave_number = input.waveNumber;
  if (input.wavePayLink !== undefined) patch.wave_pay_link = input.wavePayLink;
  if (input.city !== undefined) patch.city = input.city;
  if (input.listed !== undefined) patch.listed = input.listed;

  let row = event;
  if (Object.keys(patch).length) {
    const { data, error } = await admin()
      .from("events")
      .update(patch)
      .eq("id", event.id)
      .select(EVENT_COLUMNS)
      .single<EventRow>();
    if (error) dbError("events:update", error);
    row = data;
  }

  if (input.ticketTypes) {
    const { data: replaced, error } = await admin().rpc("replace_ticket_types", {
      p_event_id: event.id,
      p_types: ticketTypesToRows(input.ticketTypes),
    });
    if (error) dbError("events:replace_types", error);
    if (replaced !== true) {
      throw conflict("Les catégories ne sont plus modifiables après la génération des tickets.", "ticket_types_frozen");
    }
  }

  return json({ event: await buildEventDTO(row) });
});

// DELETE /api/events/:id -> { ok: true }  (brouillon uniquement, 409 sinon)
// La ligne est supprimée d'abord, sous condition « draft » (une génération concurrente l'emporte),
// puis les fichiers Storage de l'événement ({organizer_id}/{event_id}/…).
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  const { userId, event } = await requireEventOwner(id);
  if (event.status !== "draft") {
    throw conflict("Un événement dont les tickets sont générés ne peut pas être supprimé.", "not_draft");
  }

  const { data: deleted, error } = await admin()
    .from("events")
    .delete()
    .eq("id", event.id)
    .eq("status", "draft")
    .select("id");
  if (error) dbError("events:delete", error);
  if (!deleted?.length) {
    throw conflict("Un événement dont les tickets sont générés ne peut pas être supprimé.", "not_draft");
  }

  const prefix = `${userId}/${event.id}`;
  const bucket = admin().storage.from(POSTERS_BUCKET);
  const { data: files, error: listError } = await bucket.list(prefix, { limit: 1000 });
  if (listError) {
    console.error("[events:delete] liste Storage :", listError.message);
  } else if (files?.length) {
    const { error: removeError } = await bucket.remove(files.filter((f) => f.id).map((f) => `${prefix}/${f.name}`));
    if (removeError) console.error("[events:delete] suppression Storage :", removeError.message);
  }
  return json({ ok: true as const });
});
