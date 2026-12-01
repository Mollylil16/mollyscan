import type { NextRequest } from "next/server";
import type { PrintInfoDTO } from "@/types/contracts";
import { handle, json } from "@/server/http";
import { countPrintableByType, getPrintInfo } from "@/server/print";
import { limitPrintRate, resolvePrintLink } from "@/server/print-link";

type Ctx = { params: Promise<{ token: string }> };

const EMPTY: PrintInfoDTO = { totalTickets: 0, partSize: 0, parts: [] };

// GET /api/print/:token -> { event; totalTickets; byType; parts; downloadsLeft }  (sans compte)
// 404 jeton inconnu ; 410 révoqué ou expiré ; 429 au-delà de 60 consultations / min.
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { token } = await ctx.params;
  await limitPrintRate(token, "info");
  const { event, downloadsLeft } = await resolvePrintLink(token);
  const [byType, info] =
    event.status === "published"
      ? await Promise.all([countPrintableByType(event.id), getPrintInfo(event.id)])
      : [[], EMPTY];
  return json({
    event: { name: event.name, venue: event.venue, startsAt: event.starts_at },
    totalTickets: info.totalTickets,
    byType,
    parts: info.parts,
    downloadsLeft,
  });
});
