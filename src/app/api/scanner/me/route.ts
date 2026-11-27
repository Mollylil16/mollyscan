import { handle, json } from "@/server/http";
import { buildScannerSession } from "@/server/scanner";
import { requireScanner } from "@/server/scanner-session";

// GET /api/scanner/me -> ScannerSessionDTO
export const GET = handle(async () => {
  const { scanner, event } = await requireScanner();
  return json(await buildScannerSession(scanner, event));
});
