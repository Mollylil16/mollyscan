import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, json, readJson } from "@/server/http";
import { scanPayload } from "@/server/scanner";
import { requireScanner } from "@/server/scanner-session";

const schema = z.object({
  payload: z.string().min(1).max(512),
  // "camera" (défaut) : QR signé MS1 uniquement ; "manual" : code nu accepté
  source: z.enum(["camera", "manual"]).default("camera"),
  // une lecture physique ; renvoyé à l'identique lors d'un nouvel essai après erreur réseau
  attemptId: z.uuid().optional(),
});

// POST /api/scanner/scan -> ScanResponseDTO
export const POST = handle(async (req: NextRequest) => {
  const { scanner, event } = await requireScanner();
  const { payload, source, attemptId } = await readJson(req, schema);
  return json(await scanPayload(scanner, event, payload, source, attemptId ?? null));
});
