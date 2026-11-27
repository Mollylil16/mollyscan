import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { handle, readQuery } from "@/server/http";
import { buildEventPdf, pdfResponse } from "@/server/print";

type Ctx = { params: Promise<{ id: string }> };

// ≈ 6 s pour 1000 tickets en local ; 10 000 tickets ≈ 1 min. Plafond Vercel (Fluid compute) : 300 s.
export const maxDuration = 300;

const querySchema = z.object({
  layout: z.enum(["a4", "single"]).default("a4"),
  type: z.uuid().optional(),
});

// GET /api/events/:id/tickets.pdf?layout=a4|single&type=<ticketTypeId> -> application/pdf
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const { layout, type } = readQuery(req, querySchema);
  const bytes = await buildEventPdf(event, layout, type);
  return pdfResponse(bytes, event.name, layout);
});
