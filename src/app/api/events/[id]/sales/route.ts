import type { NextRequest } from "next/server";
import { requireEventOwner } from "@/server/auth";
import { handle, json } from "@/server/http";
import { listSales } from "@/server/logs";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/events/:id/sales -> { items: SaleDTO[] }
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  return json({ items: await listSales(event.id) });
});
