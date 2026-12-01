import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { handle, json, readQuery } from "@/server/http";
import { getPrintInfo } from "@/server/print";

type Ctx = { params: Promise<{ id: string }> };

const querySchema = z.object({ type: z.uuid().optional() });

// GET /api/events/:id/print-info?type=<ticketTypeId> -> PrintInfoDTO
// Tickets imprimables (lot initial, ni utilisés ni annulés) découpés en parties de PRINT_PART_SIZE.
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const { type } = readQuery(req, querySchema);
  return json(await getPrintInfo(event.id, type));
});
