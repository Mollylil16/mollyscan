import type { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, handle, readQuery } from "@/server/http";
import { parsePart, pdfResponse, preparePrintPart } from "@/server/print";
import { limitPrintRate, registerPrintDownload, resolvePrintLink } from "@/server/print-link";

type Ctx = { params: Promise<{ token: string }> };

export const maxDuration = 60;

const querySchema = z.object({ layout: z.enum(["a4", "single"]).default("a4"), part: z.string().optional() });

// GET /api/print/:token/pdf?layout=a4|single&part=<1..N> -> application/pdf (sans compte)
// Chaque téléchargement est décompté (atomiquement) AVANT le rendu ; 410 si révoqué, expiré ou épuisé.
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { token } = await ctx.params;
  await limitPrintRate(token, "pdf");
  const { event } = await resolvePrintLink(token);
  const q = readQuery(req, querySchema);
  const part = parsePart(q.part);
  const prep = await preparePrintPart(event, part);
  await registerPrintDownload(token, {
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent"),
    layout: q.layout,
    part,
  });
  const bytes = await prep.render(q.layout);
  return pdfResponse(bytes, event.name, q.layout, part, prep.info.parts.length);
});
