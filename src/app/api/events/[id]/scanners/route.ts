import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { formatAccessCode, generateAccessCode, hashAccessCode } from "@/server/crypto";
import { admin } from "@/server/db";
import { dbError, handle, json, readJson } from "@/server/http";
import { toScannerDTO } from "@/server/scanner";
import { SCANNER_COLUMNS, type ScannerRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

const createSchema = z.object({
  label: z.string().trim().min(1).max(60),
  canResell: z.boolean(),
});

// GET /api/events/:id/scanners -> { items: ScannerDTO[] }
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const { data, error } = await admin()
    .from("scanners")
    .select(SCANNER_COLUMNS)
    .eq("event_id", event.id)
    .order("created_at");
  if (error) dbError("scanners:list", error);
  return json({ items: ((data ?? []) as ScannerRow[]).map(toScannerDTO) });
});

// POST /api/events/:id/scanners -> { scanner: ScannerDTO; accessCode: string }  (code affiché UNE fois)
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const input = await readJson(req, createSchema);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateAccessCode();
    const { data, error } = await admin()
      .from("scanners")
      .insert({
        event_id: event.id,
        label: input.label,
        can_resell: input.canResell,
        access_code_hmac: hashAccessCode(code),
      })
      .select(SCANNER_COLUMNS)
      .single<ScannerRow>();
    if (error) {
      if (error.code === "23505") continue; // code déjà attribué ailleurs : on en tire un autre
      dbError("scanners:create", error);
    }
    return json({ scanner: toScannerDTO(data), accessCode: formatAccessCode(code) }, { status: 201 });
  }
  throw new Error("scanners:create: collisions répétées");
});
