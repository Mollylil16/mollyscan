import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin } from "@/server/db";
import { buildEventDTO } from "@/server/events";
import { dbError, handle, json, readJson } from "@/server/http";
import { setOnlineSales } from "@/server/orders";
import { EVENT_COLUMNS, type EventRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({
  enabled: z.boolean(),
  quotas: z
    .array(z.object({ ticketTypeId: z.uuid(), onlineQuantity: z.number().int().min(0).max(5000) }))
    .max(20)
    .default([]),
  listed: z.boolean().optional(),
});

// PATCH /api/events/:id/online -> { event: EventDTO }  (activation + quotas en ligne, après publication)
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const input = await readJson(req, schema);
  await setOnlineSales(event, input);
  if (input.listed !== undefined) {
    const { error: listedError } = await admin().from("events").update({ listed: input.listed }).eq("id", event.id);
    if (listedError) dbError("online:listed", listedError);
  }
  const { data, error } = await admin().from("events").select(EVENT_COLUMNS).eq("id", event.id).single<EventRow>();
  if (error) dbError("online:read", error);
  return json({ event: await buildEventDTO(data) });
});
