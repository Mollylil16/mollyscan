import type { NextRequest } from "next/server";
import { clientIp, handle, json, PUBLIC_CACHE } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getOrganizerPage } from "@/server/showcase";

type Ctx = { params: Promise<{ slug: string }> };

// GET /api/public/organizers/:slug -> { organizer: OrganizerPublicDTO; upcoming; past (≤ 12) }
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await rateLimit(`public-organizer:ip:${clientIp(req)}`, 120, 60);
  const { slug } = await ctx.params;
  return json(await getOrganizerPage(slug), { headers: PUBLIC_CACHE });
});
