import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin } from "@/server/db";
import { dbError, handle, json, readQuery } from "@/server/http";
import { SCAN_COLUMNS, toScanLogs } from "@/server/logs";
import type { ScanRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

const PAGE = 50;

const querySchema = z.object({
  result: z.enum(["ok", "already_used", "invalid", "wrong_event", "void"]).optional().or(z.literal("").transform(() => undefined)),
  // curseur opaque = identifiant (bigint) du dernier scan reçu
  cursor: z.string().regex(/^\d{1,18}$/).optional().or(z.literal("").transform(() => undefined)),
});

// GET /api/events/:id/scans?result=&cursor= -> { items: ScanLogDTO[]; nextCursor: string | null }
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const { result, cursor } = readQuery(req, querySchema);

  let q = admin().from("scans").select(SCAN_COLUMNS).eq("event_id", event.id);
  if (result) q = q.eq("result", result);
  if (cursor) q = q.lt("id", cursor);
  const { data, error } = await q.order("id", { ascending: false }).limit(PAGE + 1);
  if (error) dbError("scans:list", error);

  const rows = (data ?? []) as ScanRow[];
  const page = rows.slice(0, PAGE);
  const items = await toScanLogs(event.id, page);
  return json({ items, nextCursor: rows.length > PAGE ? String(page[page.length - 1].id) : null });
});
