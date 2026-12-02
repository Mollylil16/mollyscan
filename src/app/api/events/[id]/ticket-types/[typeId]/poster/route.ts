import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin, POSTERS_BUCKET } from "@/server/db";
import { buildEventDTO } from "@/server/events";
import { assertSameOrigin, badRequest, dbError, handle, json, notFound, readJson } from "@/server/http";
import type { EventRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string; typeId: string }> };

const storagePath = z
  .string()
  .min(3)
  .max(512)
  .regex(/^[A-Za-z0-9_\-./]+$/, "Chemin de fichier invalide.")
  .refine((p) => !p.includes("..") && !p.includes("//") && !p.startsWith("/"), "Chemin de fichier invalide.");

// PNG/JPEG uniquement : pdf-lib n'intègre que ces deux formats
const schema = z.object({
  posterPath: storagePath.refine((p) => /\.(png|jpe?g)$/i.test(p), "Créa : PNG ou JPEG attendu."),
  ticketBgPath: storagePath.refine((p) => /\.(png|jpe?g)$/i.test(p), "Fond de ticket : PNG ou JPEG attendu."),
  bgAspect: z.number().min(0.5).max(10),
});

async function ownedType(event: EventRow, typeId: string) {
  if (!z.uuid().safeParse(typeId).success) throw notFound("Catégorie introuvable.");
  const { data, error } = await admin()
    .from("ticket_types")
    .select("id")
    .eq("id", typeId)
    .eq("event_id", event.id)
    .maybeSingle();
  if (error) dbError("type_poster:type", error);
  if (!data) throw notFound("Catégorie introuvable.");
}

async function setCrea(event: EventRow, typeId: string, values: Record<string, unknown>) {
  // Seules ces colonnes changent : le déclencheur de gel l'autorise même après publication.
  const { error } = await admin().from("ticket_types").update(values).eq("id", typeId).eq("event_id", event.id);
  if (error) dbError("type_poster:update", error);
  return json({ event: await buildEventDTO(event) });
}

// POST /api/events/:id/ticket-types/:typeId/poster -> { event: EventDTO }
// Créa propre à la catégorie (brouillon ou publié) ; fichiers déjà déposés sous `${userId}/${eventId}/`.
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id, typeId } = await ctx.params;
  const { userId, event } = await requireEventOwner(id);
  await ownedType(event, typeId);
  const input = await readJson(req, schema);

  const prefix = `${userId}/${event.id}/`;
  for (const p of [input.posterPath, input.ticketBgPath]) {
    if (!p.startsWith(prefix)) throw badRequest(`Le fichier doit être déposé sous « ${prefix} ».`, "invalid_path");
  }
  const bucket = admin().storage.from(POSTERS_BUCKET);
  const [poster, bg] = await Promise.all([bucket.exists(input.posterPath), bucket.exists(input.ticketBgPath)]);
  if (!poster.data || !bg.data) throw badRequest("Fichier introuvable dans le stockage. Relancez l'envoi.", "file_missing");

  return setCrea(event, typeId, {
    poster_path: input.posterPath,
    ticket_bg_path: input.ticketBgPath,
    bg_aspect: Math.round(input.bgAspect * 10000) / 10000,
  });
});

// DELETE /api/events/:id/ticket-types/:typeId/poster -> { event: EventDTO }  (retour à l'affiche de l'événement)
// Les fichiers restent dans le stockage (un billet déjà envoyé peut encore les afficher) ; seul le lien est retiré.
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id, typeId } = await ctx.params;
  const { event } = await requireEventOwner(id);
  await ownedType(event, typeId);
  return setCrea(event, typeId, { poster_path: null, ticket_bg_path: null, bg_aspect: null });
});
