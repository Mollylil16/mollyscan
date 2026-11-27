import type { NextRequest } from "next/server";
import { handle, json } from "@/server/http";
import { countPrintableByType } from "@/server/print";
import { resolvePrintLink } from "@/server/print-link";

type Ctx = { params: Promise<{ token: string }> };

// GET /api/print/:token -> { event: { name, venue, startsAt }; totalTickets; byType: { name, count }[] }  (sans compte)
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { token } = await ctx.params;
  const event = await resolvePrintLink(token);
  const byType = event.status === "published" ? await countPrintableByType(event.id) : [];
  return json({
    event: { name: event.name, venue: event.venue, startsAt: event.starts_at },
    totalTickets: byType.reduce((n, t) => n + t.count, 0),
    byType,
  });
});
