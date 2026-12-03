import type { NextRequest } from "next/server";
import type { EventDTO } from "@/types/contracts";
import { requireUser } from "@/server/auth";
import { admin } from "@/server/db";
import { buildEventDTO, buildEventDTOs, createEventSchema, loadProgress, ticketTypesToRows } from "@/server/events";
import { dbError, handle, json, readJson } from "@/server/http";
import { EVENT_COLUMNS, type EventRow } from "@/server/rows";

// GET /api/events -> { events: (EventDTO & { totalIssued; totalScanned })[] }
export const GET = handle(async () => {
  const { userId } = await requireUser();
  const { data, error } = await admin()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("organizer_id", userId)
    .order("starts_at", { ascending: false })
    .limit(500);
  if (error) dbError("events:list", error);
  const rows = (data ?? []) as EventRow[];
  const [dtos, progress] = await Promise.all([buildEventDTOs(rows), loadProgress(rows.map((r) => r.id))]);
  const events: (EventDTO & { totalIssued: number; totalScanned: number })[] = dtos.map((e) => ({
    ...e,
    totalIssued: progress.get(e.id)?.issued ?? 0,
    totalScanned: progress.get(e.id)?.scanned ?? 0,
  }));
  return json({ events });
});

// POST /api/events -> { event: EventDTO }  (idempotent avec clientRef)
export const POST = handle(async (req: NextRequest) => {
  const { userId, email } = await requireUser();
  const input = await readJson(req, createEventSchema);

  // Filet de sécurité si le profil n'a pas été créé par le déclencheur d'inscription.
  const { error: profileError } = await admin()
    .from("organizers")
    .upsert({ id: userId, email }, { onConflict: "id", ignoreDuplicates: true });
  if (profileError) dbError("events:create:profile", profileError);

  const { data: eventId, error } = await admin().rpc("create_event", {
    p_organizer_id: userId,
    p_event: {
      name: input.name,
      venue: input.venue,
      starts_at: input.startsAt,
      description: input.description ?? null,
      allow_resale: input.allowResale,
      resale_limit: input.resaleLimit ?? null,
      wave_number: input.waveNumber ?? null,
      wave_pay_link: input.wavePayLink ?? null,
      // rejouer avec la même clé renvoie le brouillon déjà créé (double clic, réseau instable)
      client_ref: input.clientRef ?? null,
    },
    p_types: ticketTypesToRows(input.ticketTypes),
  });
  if (error) dbError("events:create", error);
  if (input.city !== undefined || input.listed !== undefined) {
    const { error: showcaseError } = await admin()
      .from("events")
      .update({ ...(input.city !== undefined ? { city: input.city } : {}), ...(input.listed !== undefined ? { listed: input.listed } : {}) })
      .eq("id", eventId as string);
    if (showcaseError) dbError("events:create:showcase", showcaseError);
  }

  const { data: row, error: readError } = await admin()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", eventId as string)
    .single<EventRow>();
  if (readError) dbError("events:create:read", readError);
  return json({ event: await buildEventDTO(row) }, { status: 201 });
});
