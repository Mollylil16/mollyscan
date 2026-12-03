import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { admin } from "@/server/db";
import { buildEventDTO, waveNumberInput, wavePayLinkInput } from "@/server/events";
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
  // absent = inchangé ; null = retirer (sans numéro ni lien, DEFAULT_WAVE_NUMBER s'applique)
  waveNumber: waveNumberInput,
  wavePayLink: wavePayLinkInput,
});

// PATCH /api/events/:id/online -> { event: EventDTO }  (activation + quotas en ligne, après publication)
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const input = await readJson(req, schema);
  await setOnlineSales(event, input);
  const patch: Record<string, unknown> = {};
  if (input.listed !== undefined) patch.listed = input.listed;
  if (input.waveNumber !== undefined) patch.wave_number = input.waveNumber;
  if (input.wavePayLink !== undefined) patch.wave_pay_link = input.wavePayLink;
  if (Object.keys(patch).length) {
    const { error: patchError } = await admin().from("events").update(patch).eq("id", event.id);
    if (patchError) dbError("online:patch", patchError);
  }
  const { data, error } = await admin().from("events").select(EVENT_COLUMNS).eq("id", event.id).single<EventRow>();
  if (error) dbError("online:read", error);
  return json({ event: await buildEventDTO(data) });
});
