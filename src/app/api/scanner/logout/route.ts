import type { NextRequest } from "next/server";
import { assertSameOrigin, handle, json } from "@/server/http";
import { clearScannerSession } from "@/server/scanner-session";

// POST /api/scanner/logout -> { ok: true }
export const POST = handle(async (req: NextRequest) => {
  assertSameOrigin(req);
  await clearScannerSession();
  return json({ ok: true as const });
});
