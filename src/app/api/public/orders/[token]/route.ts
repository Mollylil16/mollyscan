import type { NextRequest } from "next/server";
import { clientIp, handle, json } from "@/server/http";
import { getPublicOrder } from "@/server/orders";
import { rateLimit } from "@/server/rate-limit";

type Ctx = { params: Promise<{ token: string }> };

// GET /api/public/orders/:token -> { order: PublicOrderDTO }  (QR seulement si confirmée et billet valide)
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await rateLimit(`public-order:ip:${clientIp(req)}`, 60, 60);
  const { token } = await ctx.params;
  return json({ order: await getPublicOrder(token) });
});
