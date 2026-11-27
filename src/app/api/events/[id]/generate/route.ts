import type { NextRequest } from "next/server";
import { requireEventOwner } from "@/server/auth";
import { generateTicketCodes } from "@/server/crypto";
import { admin } from "@/server/db";
import { buildEventDTO } from "@/server/events";
import { assertSameOrigin, badRequest, conflict, dbError, handle, json } from "@/server/http";
import { EVENT_COLUMNS, type EventRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

// POST /api/events/:id/generate -> { event: EventDTO; generated: number }
// Opération unique : 409 si déjà faite. Tout est inséré en une transaction SQL (generate_tickets) :
// soit tous les tickets existent et l'événement est publié, soit rien n'a changé.
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);

  if (event.status !== "draft") throw conflict("Les tickets ont déjà été générés.", "already_generated");
  if (!event.ticket_bg_path) throw badRequest("Ajoutez l'affiche avant de générer les tickets.", "no_poster");

  let generated = 0;
  for (let attempt = 0; ; attempt++) {
    const { data: types, error: typesError } = await admin()
      .from("ticket_types")
      .select("quantity")
      .eq("event_id", event.id);
    if (typesError) dbError("generate:types", typesError);
    const total = (types ?? []).reduce((n: number, t: { quantity: number }) => n + t.quantity, 0);
    if (!total) throw badRequest("Ajoutez au moins une catégorie de tickets.", "no_ticket_types");

    const { data, error } = await admin().rpc("generate_tickets", {
      p_event_id: event.id,
      p_codes: generateTicketCodes(total),
    });
    if (error) {
      // collision avec un code existant (probabilité infime) : nouveaux codes, nouvelle transaction
      if (error.code === "23505" && attempt < 3) continue;
      dbError("generate_tickets", error);
    }
    const res = data as { generated?: number; error?: string };
    if (res.error === "already_generated") throw conflict("Les tickets ont déjà été générés.", "already_generated");
    if (res.error === "no_poster") throw badRequest("Ajoutez l'affiche avant de générer les tickets.", "no_poster");
    if (res.error === "no_ticket_types") throw badRequest("Ajoutez au moins une catégorie de tickets.", "no_ticket_types");
    if (res.error === "too_many_tickets") throw badRequest("10 000 tickets au maximum par événement.", "too_many_tickets");
    if (res.error === "code_count_mismatch") {
      // catégories modifiées entre-temps : on relit et on recommence
      if (attempt < 3) continue;
      throw conflict("Les catégories ont changé pendant la génération. Réessayez.", "concurrent_update");
    }
    if (res.error) throw conflict("Génération impossible.", res.error);
    generated = res.generated ?? 0;
    break;
  }

  const { data: row, error } = await admin().from("events").select(EVENT_COLUMNS).eq("id", event.id).single<EventRow>();
  if (error) dbError("generate:read", error);
  return json({ event: await buildEventDTO(row), generated });
});
