import "server-only";

import { PRINT_PART_SIZE } from "@/lib/ticket-layout";
import type { PrintInfoDTO } from "@/types/contracts";
import { ticketQrPayload } from "./crypto";
import { admin, fetchAll, POSTERS_BUCKET } from "./db";
import { aspectOf, loadTicketTypes } from "./events";
import { conflict, dbError, HttpError } from "./http";
import { renderTicketsPdf, type PdfBackground, type PdfLayout } from "./pdf";
import type { EventRow, TicketRow } from "./rows";

/**
 * Impression. Tickets imprimables : lot initial au statut « valid » (ni utilisés ni annulés ;
 * les ventes sur place sont numériques), ordonnés par numéro de série, découpés en parties de
 * PRINT_PART_SIZE tickets (une réponse Vercel est limitée à 4,5 Mo).
 * Les parties sont calculées au moment de la demande : si des tickets sont utilisés ou annulés
 * entre deux téléchargements, les bornes des parties suivantes se décalent (voir fromSerial/toSerial).
 */

export async function getPrintInfo(eventId: string, typeId?: string): Promise<PrintInfoDTO> {
  const { data, error } = await admin().rpc("print_parts", {
    p_event_id: eventId,
    p_type_id: typeId ?? null,
    p_part_size: PRINT_PART_SIZE,
  });
  if (error) dbError("print_parts", error);
  return data as PrintInfoDTO;
}

async function loadPartTickets(eventId: string, part: number, typeId?: string) {
  return fetchAll<Pick<TicketRow, "code" | "serial" | "ticket_type_id">>(
    "loadPartTickets",
    (from, to) => {
      let q = admin()
        .from("tickets")
        .select("code, serial, ticket_type_id")
        .eq("event_id", eventId)
        .eq("origin", "batch")
        .eq("status", "valid");
      if (typeId) q = q.eq("ticket_type_id", typeId);
      return q.order("serial").range(from, to);
    },
    { start: (part - 1) * PRINT_PART_SIZE, limit: PRINT_PART_SIZE },
  );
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

/**
 * Valide la demande (événement généré, partie existante) SANS rien rendre, pour que l'appelant
 * puisse décompter un téléchargement avant le rendu. `render()` produit le PDF de la partie.
 */
export async function preparePrintPart(event: EventRow, part: number, typeId?: string) {
  if (event.status !== "published") throw conflict("Générez les tickets avant d'imprimer.", "not_generated");
  const info = await getPrintInfo(event.id, typeId);
  const partCount = Math.max(1, info.parts.length);
  if (part > partCount) {
    throw new HttpError(404, "part_not_found", `Partie ${part} inexistante (${partCount} au total).`);
  }
  return {
    info,
    render: async (layout: PdfLayout): Promise<Uint8Array> => {
      const [types, tickets, background] = await Promise.all([
        loadTicketTypes([event.id]),
        info.totalTickets ? loadPartTickets(event.id, part, typeId) : Promise.resolve([]),
        downloadBackground(event.ticket_bg_path),
      ]);
      const typeMap = new Map((types.get(event.id) ?? []).map((t) => [t.id, t]));
      // créas des catégories présentes dans cette partie (chacune téléchargée et intégrée une fois)
      const present = [...new Set(tickets.map((t) => t.ticket_type_id))]
        .map((id) => typeMap.get(id))
        .filter((t) => !!t?.ticket_bg_path);
      const typeBackgrounds: Record<string, PdfBackground> = {};
      await Promise.all(
        present.map(async (t) => {
          typeBackgrounds[t!.id] = { bytes: await downloadBackground(t!.ticket_bg_path), aspect: aspectOf(t!) };
        }),
      );
      return renderTicketsPdf({
        typeBackgrounds,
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
            bgKey: t.ticket_type_id,
            qrPayload: ticketQrPayload(event.id, t.code),
          };
        }),
      });
    },
  };
}

/** Réponse PDF (téléchargement). */
export function pdfResponse(bytes: Uint8Array, eventName: string, layout: PdfLayout, part: number, partCount: number) {
  const slug =
    eventName
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase()
      .slice(0, 60) || "evenement";
  const suffix = partCount > 1 ? `-partie-${part}-sur-${partCount}` : "";
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="tickets-${slug}-${layout}${suffix}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/** Tickets imprimables par catégorie (une requête de comptage par catégorie). */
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
        .eq("status", "valid");
      if (error) dbError("countPrintableByType", error);
      return { name: t.name, count: count ?? 0 };
    }),
  );
}

/** `part` en query : entier ≥ 1, défaut 1. */
export function parsePart(raw: string | undefined): number {
  if (raw === undefined || raw === "") return 1;
  if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1) {
    throw new HttpError(400, "validation_error", "Numéro de partie invalide.");
  }
  return Number(raw);
}
