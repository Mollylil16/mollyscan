import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, readQuery } from "@/server/http";
import { buildEventPdf, pdfResponse } from "@/server/print";
import { resolvePrintLink } from "@/server/print-link";

type Ctx = { params: Promise<{ token: string }> };

export const maxDuration = 300;

const querySchema = z.object({ layout: z.enum(["a4", "single"]).default("a4") });

// GET /api/print/:token/pdf?layout=a4|single -> application/pdf (sans compte)
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { token } = await ctx.params;
  const event = await resolvePrintLink(token);
  const { layout } = readQuery(req, querySchema);
  const bytes = await buildEventPdf(event, layout);
  return pdfResponse(bytes, event.name, layout);
});
