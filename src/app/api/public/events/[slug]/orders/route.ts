import type { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, handle, json, readJson } from "@/server/http";
import { createPublicOrder } from "@/server/orders";

type Ctx = { params: Promise<{ slug: string }> };

const schema = z.object({
  ticketTypeId: z.uuid(),
  quantity: z.number().int().min(1).max(10),
  buyerName: z.string().trim().min(2).max(120),
  buyerPhone: z.string().trim().min(6).max(32).regex(/^[+\d\s().-]+$/, "Numéro WhatsApp invalide."),
  waveRef: z.string().trim().min(1).max(80),
  idempotencyKey: z.uuid().optional(),
});

// POST /api/public/events/:slug/orders -> { order: PublicOrderDTO }
// 201 ; 409 quota épuisé / réf. Wave déjà utilisée / vente fermée ; 429 (10 / 10 min par IP, 5 / h par numéro).
// readJson impose JSON + même origine (CSRF).
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { slug } = await ctx.params;
  const input = await readJson(req, schema);
  return json({ order: await createPublicOrder(slug, input, clientIp(req)) }, { status: 201 });
});
