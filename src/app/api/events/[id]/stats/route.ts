import type { NextRequest } from "next/server";
import type { EventStatsDTO } from "@/types/contracts";
import { requireEventOwner } from "@/server/auth";
import { admin } from "@/server/db";
import { dbError, handle, json } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/events/:id/stats -> EventStatsDTO (une seule fonction SQL agrégée)
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const { data, error } = await admin().rpc("event_stats", { p_event_id: event.id });
  if (error) dbError("event_stats", error);
  return json(data as EventStatsDTO);
});
