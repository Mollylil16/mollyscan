import type { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, handle, json, PUBLIC_CACHE, readQuery } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getCatalog } from "@/server/showcase";

const querySchema = z.object({
  q: z.string().trim().max(80).optional(),
  city: z.string().trim().max(60).optional(),
  when: z.enum(["all", "weekend", "month"]).default("all"),
  cursor: z.string().max(200).optional(),
});

// GET /api/public/catalog?q=&city=&when=all|weekend|month&cursor= -> { items; nextCursor; cities }
export const GET = handle(async (req: NextRequest) => {
  await rateLimit(`public-catalog:ip:${clientIp(req)}`, 120, 60);
  const q = readQuery(req, querySchema);
  return json(await getCatalog({ ...q, cursor: q.cursor || undefined }), { headers: PUBLIC_CACHE });
});
