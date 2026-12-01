import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { handle, readQuery } from "@/server/http";
import { parsePart, pdfResponse, preparePrintPart } from "@/server/print";

type Ctx = { params: Promise<{ id: string }> };

// Une partie (PRINT_PART_SIZE = 800 tickets) se rend en quelques secondes : 60 s suffit, même
// sans Fluid compute (plafond Hobby).
export const maxDuration = 60;

const querySchema = z.object({
  layout: z.enum(["a4", "single"]).default("a4"),
  type: z.uuid().optional(),
  part: z.string().optional(),
});

// GET /api/events/:id/tickets.pdf?layout=a4|single&type=<ticketTypeId>&part=<1..N> -> application/pdf
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const q = readQuery(req, querySchema);
  const part = parsePart(q.part);
  const prep = await preparePrintPart(event, part, q.type);
  const bytes = await prep.render(q.layout);
  return pdfResponse(bytes, event.name, q.layout, part, prep.info.parts.length);
});
