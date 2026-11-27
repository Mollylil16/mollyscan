import "server-only";

import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { admin } from "./db";
import { dbError, notFound, unauthorized } from "./http";
import { EVENT_COLUMNS, type EventRow } from "./rows";

const uuid = z.uuid();

/**
 * Organisateur connecté. Utilise getUser() (vérifié auprès du serveur Auth),
 * jamais getSession() qui se contente de lire le cookie.
 */
export async function requireUser(): Promise<{ userId: string; email: string | null }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw unauthorized("Connectez-vous pour continuer.");
  return { userId: data.user.id, email: data.user.email ?? null };
}

/**
 * Vérifie que l'événement appartient à l'organisateur connecté, AVANT tout usage du client admin
 * pour cet événement. Un événement d'un autre organisateur répond 404 (on ne révèle pas son existence).
 */
export async function requireEventOwner(eventId: string): Promise<{ userId: string; event: EventRow }> {
  const { userId } = await requireUser();
  if (!uuid.safeParse(eventId).success) throw notFound("Événement introuvable.");
  const { data, error } = await admin()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", eventId)
    .eq("organizer_id", userId)
    .maybeSingle<EventRow>();
  if (error) dbError("requireEventOwner", error);
  if (!data) throw notFound("Événement introuvable.");
  return { userId, event: data };
}
