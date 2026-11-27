import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin, POSTERS_BUCKET } from "@/server/db";
import { buildEventDTO } from "@/server/events";
import { badRequest, dbError, handle, json, readJson } from "@/server/http";
import { EVENT_COLUMNS, type EventRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

const storagePath = z
  .string()
  .min(3)
  .max(512)
  .regex(/^[A-Za-z0-9_\-./]+$/, "Chemin de fichier invalide.")
  .refine((p) => !p.includes("..") && !p.includes("//") && !p.startsWith("/"), "Chemin de fichier invalide.");

const schema = z.object({
  posterPath: storagePath.refine((p) => /\.(png|jpe?g|webp)$/i.test(p), "Affiche : PNG, JPEG ou WebP attendu."),
  // le PDF (pdf-lib) ne sait intégrer que PNG et JPEG
  ticketBgPath: storagePath.refine((p) => /\.(png|jpe?g)$/i.test(p), "Fond de ticket : PNG ou JPEG attendu."),
});

// POST /api/events/:id/poster -> { event: EventDTO }
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { userId, event } = await requireEventOwner(id);
  const input = await readJson(req, schema);

  // Les fichiers doivent être sous le dossier de l'organisateur ET de cet événement.
  const prefix = `${userId}/${event.id}/`;
  for (const p of [input.posterPath, input.ticketBgPath]) {
    if (!p.startsWith(prefix)) throw badRequest(`Le fichier doit être déposé sous « ${prefix} ».`, "invalid_path");
  }

  const bucket = admin().storage.from(POSTERS_BUCKET);
  const [poster, bg] = await Promise.all([bucket.exists(input.posterPath), bucket.exists(input.ticketBgPath)]);
  if (!poster.data || !bg.data) throw badRequest("Fichier introuvable dans le stockage. Relancez l'envoi.", "file_missing");

  const { data, error } = await admin()
    .from("events")
    .update({ poster_path: input.posterPath, ticket_bg_path: input.ticketBgPath })
    .eq("id", event.id)
    .select(EVENT_COLUMNS)
    .single<EventRow>();
  if (error) dbError("events:poster", error);
  return json({ event: await buildEventDTO(data) });
});
