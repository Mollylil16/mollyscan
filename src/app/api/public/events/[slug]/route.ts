import type { NextRequest } from "next/server";
import { clientIp, handle, json } from "@/server/http";
import { getPublicEvent } from "@/server/orders";
import { rateLimit } from "@/server/rate-limit";

type Ctx = { params: Promise<{ slug: string }> };

// GET /api/public/events/:slug -> PublicEventDTO  (404 si vente en ligne désactivée ou événement passé)
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await rateLimit(`public-event:ip:${clientIp(req)}`, 120, 60);
  const { slug } = await ctx.params;
  return json(await getPublicEvent(slug));
});
