import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, json, readJson } from "@/server/http";
import { scanPayload } from "@/server/scanner";
import { requireScanner } from "@/server/scanner-session";

const schema = z.object({ payload: z.string().min(1).max(512) });

// POST /api/scanner/scan -> ScanResponseDTO
export const POST = handle(async (req: NextRequest) => {
  const { scanner, event } = await requireScanner();
  const { payload } = await readJson(req, schema);
  return json(await scanPayload(scanner, event, payload));
});
