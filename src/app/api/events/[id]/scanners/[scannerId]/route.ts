import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin } from "@/server/db";
import { badRequest, dbError, handle, json, notFound, readJson } from "@/server/http";
import { SCANNER_COLUMNS, type ScannerRow } from "@/server/rows";
import { toScannerDTO } from "@/server/scanner";

type Ctx = { params: Promise<{ id: string; scannerId: string }> };

const schema = z.object({
  active: z.boolean().optional(),
  canResell: z.boolean().optional(),
  label: z.string().trim().min(1).max(60).optional(),
});

// PATCH /api/events/:id/scanners/:scannerId -> { scanner: ScannerDTO }
// active=false révoque immédiatement : chaque requête scanneur relit ce champ.
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id, scannerId } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const input = await readJson(req, schema);
  if (!z.uuid().safeParse(scannerId).success) throw notFound("Accès scanneur introuvable.");

  const patch: Record<string, unknown> = {};
  if (input.active !== undefined) patch.active = input.active;
  if (input.canResell !== undefined) patch.can_resell = input.canResell;
  if (input.label !== undefined) patch.label = input.label;
  if (!Object.keys(patch).length) throw badRequest("Aucune modification.", "empty_patch");

  const { data, error } = await admin()
    .from("scanners")
    .update(patch)
    .eq("id", scannerId)
    .eq("event_id", event.id)
    .select(SCANNER_COLUMNS)
    .maybeSingle<ScannerRow>();
  if (error) dbError("scanners:update", error);
  if (!data) throw notFound("Accès scanneur introuvable.");
  return json({ scanner: toScannerDTO(data) });
});
