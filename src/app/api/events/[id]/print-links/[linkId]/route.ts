import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin } from "@/server/db";
import { assertSameOrigin, dbError, handle, json, notFound } from "@/server/http";

type Ctx = { params: Promise<{ id: string; linkId: string }> };

// DELETE /api/events/:id/print-links/:linkId -> { ok: true }  (révocation immédiate, idempotente)
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id, linkId } = await ctx.params;
  const { event } = await requireEventOwner(id);
  if (!z.uuid().safeParse(linkId).success) throw notFound("Lien introuvable.");

  const { data, error } = await admin()
    .from("print_links")
    .select("id, revoked_at")
    .eq("id", linkId)
    .eq("event_id", event.id)
    .maybeSingle();
  if (error) dbError("print_links:revoke:read", error);
  if (!data) throw notFound("Lien introuvable.");
  if (!(data as { revoked_at: string | null }).revoked_at) {
    const { error: updateError } = await admin()
      .from("print_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", linkId)
      .eq("event_id", event.id)
      .is("revoked_at", null);
    if (updateError) dbError("print_links:revoke", updateError);
  }
  return json({ ok: true as const });
});
