import "server-only";

import { hashPrintToken, isPrintToken } from "./crypto";
import { admin } from "./db";
import { dbError, notFound } from "./http";
import { EVENT_COLUMNS, type EventRow } from "./rows";

/** Lien imprimeur : jeton valide (comparé par empreinte) et non expiré → événement. Sinon 404. */
export async function resolvePrintLink(token: string): Promise<EventRow> {
  if (!isPrintToken(token)) throw notFound("Lien d'impression invalide ou expiré.", "print_link_invalid");
  const { data: link, error } = await admin()
    .from("print_links")
    .select("event_id, expires_at")
    .eq("token_hash", hashPrintToken(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) dbError("print_link", error);
  if (!link) throw notFound("Lien d'impression invalide ou expiré.", "print_link_invalid");

  const { data: event, error: eventError } = await admin()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", (link as { event_id: string }).event_id)
    .maybeSingle<EventRow>();
  if (eventError) dbError("print_link:event", eventError);
  if (!event) throw notFound("Lien d'impression invalide ou expiré.", "print_link_invalid");
  return event;
}
