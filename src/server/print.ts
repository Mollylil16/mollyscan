import "server-only";

import { ticketQrPayload } from "./crypto";
import { admin, fetchAll, POSTERS_BUCKET } from "./db";
import { loadTicketTypes } from "./events";
import { conflict, dbError } from "./http";
import { renderTicketsPdf, type PdfLayout } from "./pdf";
import type { EventRow, TicketRow } from "./rows";

/** Tickets à imprimer : lot initial, hors tickets annulés (les ventes sur place sont numériques). */
async function loadPrintableTickets(eventId: string, typeId?: string) {
  return fetchAll<Pick<TicketRow, "code" | "serial" | "ticket_type_id">>("loadPrintableTickets", (from, to) => {
    let q = admin()
      .from("tickets")
      .select("code, serial, ticket_type_id")
      .eq("event_id", eventId)
      .eq("origin", "batch")
      .neq("status", "void");
    if (typeId) q = q.eq("ticket_type_id", typeId);
    return q.order("serial").range(from, to);
  });
}

async function downloadBackground(path: string | null): Promise<Uint8Array | null> {
  if (!path) return null;
  const { data, error } = await admin().storage.from(POSTERS_BUCKET).download(path);
  if (error || !data) {
    console.error("[print] fond introuvable :", error?.message);
    return null;
  }
  return new Uint8Array(await data.arrayBuffer());
}

export async function buildEventPdf(event: EventRow, layout: PdfLayout, typeId?: string): Promise<Uint8Array> {
  if (event.status !== "published") throw conflict("Générez les tickets avant d'imprimer.", "not_generated");
  const [types, tickets, background] = await Promise.all([
    loadTicketTypes([event.id]),
    loadPrintableTickets(event.id, typeId),
    downloadBackground(event.ticket_bg_path),
  ]);
  const typeMap = new Map((types.get(event.id) ?? []).map((t) => [t.id, t]));
  return renderTicketsPdf({
    event: { name: event.name, venue: event.venue, startsAt: event.starts_at },
    background,
    layout,
    tickets: tickets.map((t) => {
      const type = typeMap.get(t.ticket_type_id);
      return {
        code: t.code,
        serial: t.serial,
        typeName: type?.name ?? "Ticket",
        kind: type?.kind ?? "paid",
        price: type?.price ?? null,
        color: type?.color ?? "#7C5CFF",
        qrPayload: ticketQrPayload(event.id, t.code),
      };
    }),
  });
}

/** Réponse PDF (téléchargement). */
export function pdfResponse(bytes: Uint8Array, eventName: string, layout: PdfLayout): Response {
  const slug =
    eventName
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase()
      .slice(0, 60) || "evenement";
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="tickets-${slug}-${layout}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/** Nombre de tickets imprimables par catégorie (une requête de comptage par catégorie). */
export async function countPrintableByType(eventId: string): Promise<{ name: string; count: number }[]> {
  const types = (await loadTicketTypes([eventId])).get(eventId) ?? [];
  return Promise.all(
    types.map(async (t) => {
      const { count, error } = await admin()
        .from("tickets")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eventId)
        .eq("ticket_type_id", t.id)
        .eq("origin", "batch")
        .neq("status", "void");
      if (error) dbError("countPrintableByType", error);
      return { name: t.name, count: count ?? 0 };
    }),
  );
}
