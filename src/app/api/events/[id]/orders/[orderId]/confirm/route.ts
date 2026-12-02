import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { assertSameOrigin, handle, json, notFound } from "@/server/http";
import { confirmOrder } from "@/server/orders";

type Ctx = { params: Promise<{ id: string; orderId: string }> };

// POST /api/events/:id/orders/:orderId/confirm -> { order: OrderDTO; whatsappUrl: string }  (crée les billets ; idempotent)
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id, orderId } = await ctx.params;
  const { userId, event } = await requireEventOwner(id);
  if (!z.uuid().safeParse(orderId).success) throw notFound("Commande introuvable.");
  return json(await confirmOrder(event, orderId, userId));
});
