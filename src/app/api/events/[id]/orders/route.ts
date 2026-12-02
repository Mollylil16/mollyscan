import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { handle, json, readQuery } from "@/server/http";
import { listOrders } from "@/server/orders";

type Ctx = { params: Promise<{ id: string }> };

const querySchema = z.object({ status: z.enum(["pending", "confirmed", "rejected", "expired"]).optional() });

// GET /api/events/:id/orders?status=pending|confirmed|rejected|expired -> { items: OrderDTO[] }
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const { status } = readQuery(req, querySchema);
  return json({ items: await listOrders(event.id, status) });
});
