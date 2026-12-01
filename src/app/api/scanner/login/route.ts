import type { NextRequest } from "next/server";
import { z } from "zod";
import { hashAccessCode, normalizeAccessCode } from "@/server/crypto";
import { admin } from "@/server/db";
import { clientIp, dbError, handle, json, readJson, unauthorized } from "@/server/http";
import { beginLoginAttempt, markLoginSucceeded } from "@/server/rate-limit";
import { EVENT_COLUMNS, SCANNER_COLUMNS, type EventRow, type ScannerRow } from "@/server/rows";
import { buildScannerSession } from "@/server/scanner";
import { setScannerSession } from "@/server/scanner-session";

const schema = z.object({ accessCode: z.string().min(1).max(32) });

const BAD_CODE = "Code d'accès incorrect ou désactivé.";

// POST /api/scanner/login -> ScannerSessionDTO  (429 si trop de tentatives)
export const POST = handle(async (req: NextRequest) => {
  const { accessCode } = await readJson(req, schema);
  // Compté comme échec AVANT la vérification (atomique côté SQL) ; requalifié en cas de succès.
  const attemptId = await beginLoginAttempt(clientIp(req));

  const code = normalizeAccessCode(accessCode);
  let scanner: ScannerRow | null = null;
  if (code) {
    const { data, error } = await admin()
      .from("scanners")
      .select(SCANNER_COLUMNS)
      .eq("access_code_hmac", hashAccessCode(code))
      .eq("active", true)
      .maybeSingle<ScannerRow>();
    if (error) dbError("scanner:login", error);
    scanner = data;
  }

  if (!scanner) {
    throw unauthorized(BAD_CODE, "invalid_access_code");
  }

  const { data: event, error: eventError } = await admin()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", scanner.event_id)
    .single<EventRow>();
  if (eventError) dbError("scanner:login:event", eventError);

  await markLoginSucceeded(attemptId);
  await admin().from("scanners").update({ last_seen_at: new Date().toISOString() }).eq("id", scanner.id);
  await setScannerSession({ sid: scanner.id, eid: event.id, rs: scanner.can_resell });
  return json(await buildScannerSession(scanner, event));
});
