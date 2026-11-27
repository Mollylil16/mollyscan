import type { NextRequest } from "next/server";
import { z } from "zod";
import { admin } from "@/server/db";
import { dbError, handle, json, readQuery } from "@/server/http";
import { SCAN_COLUMNS, toScanLogs } from "@/server/logs";
import type { ScanRow } from "@/server/rows";
import { requireScanner } from "@/server/scanner-session";

const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });

// GET /api/scanner/history?limit=50 -> { items: ScanLogDTO[] }  (scans de ce scanneur)
export const GET = handle(async (req: NextRequest) => {
  const { scanner, event } = await requireScanner();
  const { limit } = readQuery(req, querySchema);
  const { data, error } = await admin()
    .from("scans")
    .select(SCAN_COLUMNS)
    .eq("event_id", event.id)
    .eq("scanner_id", scanner.id)
    .order("id", { ascending: false })
    .limit(limit);
  if (error) dbError("scanner:history", error);
  return json({ items: await toScanLogs(event.id, (data ?? []) as ScanRow[]) });
});
