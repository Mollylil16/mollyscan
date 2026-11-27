import type { NextRequest } from "next/server";
import { requireEventOwner } from "@/server/auth";
import { isTicketCode, normalizeCrockford } from "@/server/crypto";
import { admin } from "@/server/db";
import { assertSameOrigin, conflict, dbError, handle, json, notFound } from "@/server/http";

type Ctx = { params: Promise<{ id: string; code: string }> };

// POST /api/events/:id/tickets/:code/void -> { ok: true }
// Ticket perdu / volé : valide → annulé. Idempotent si déjà annulé ; 409 si déjà utilisé.
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id, code: rawCode } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const code = normalizeCrockford(rawCode);
  if (!isTicketCode(code)) throw notFound("Ticket introuvable.");

  const { data: updated, error } = await admin()
    .from("tickets")
    .update({ status: "void" })
    .eq("event_id", event.id)
    .eq("code", code)
    .eq("status", "valid")
    .select("id");
  if (error) dbError("tickets:void", error);
  if (updated?.length) return json({ ok: true as const });

  const { data: ticket, error: readError } = await admin()
    .from("tickets")
    .select("status")
    .eq("event_id", event.id)
    .eq("code", code)
    .maybeSingle();
  if (readError) dbError("tickets:void:read", readError);
  if (!ticket) throw notFound("Ticket introuvable.");
  if ((ticket as { status: string }).status === "void") return json({ ok: true as const });
  throw conflict("Ce ticket a déjà été utilisé à l'entrée.", "already_used");
});
