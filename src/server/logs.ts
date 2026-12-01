import "server-only";

import type { SaleDTO, ScanLogDTO } from "@/types/contracts";
import { admin, fetchAll } from "./db";
import { dbError } from "./http";
import { TICKET_TYPE_COLUMNS, type SaleRow, type ScanRow, type TicketTypeRow } from "./rows";

/**
 * Assemblage des journaux (scans, ventes) sans embarquement PostgREST : quelques requêtes
 * simples sur les tables de l'événement, puis jointure en mémoire.
 */

export const SCAN_COLUMNS = "id, event_id, scanner_id, ticket_id, result, source, replayed, created_at";
export const SALE_COLUMNS =
  "id, event_id, scanner_id, ticket_id, ticket_type_id, amount, payment_method, payment_ref, buyer_name, buyer_phone, created_at";

interface Lookups {
  scanners: Map<string, string>;
  types: Map<string, TicketTypeRow>;
  tickets: Map<string, { code: string; serial: number; ticket_type_id: string }>;
}

async function loadLookups(eventId: string, ticketIds: string[]): Promise<Lookups> {
  const ids = [...new Set(ticketIds)];
  const [scannersRes, typesRes, tickets] = await Promise.all([
    admin().from("scanners").select("id, label").eq("event_id", eventId),
    admin().from("ticket_types").select(TICKET_TYPE_COLUMNS).eq("event_id", eventId),
    loadTicketsByIds(eventId, ids),
  ]);
  if (scannersRes.error) dbError("lookups:scanners", scannersRes.error);
  if (typesRes.error) dbError("lookups:types", typesRes.error);
  return {
    scanners: new Map((scannersRes.data ?? []).map((s: { id: string; label: string }) => [s.id, s.label])),
    types: new Map(((typesRes.data ?? []) as TicketTypeRow[]).map((t) => [t.id, t])),
    tickets,
  };
}

async function loadTicketsByIds(eventId: string, ids: string[]) {
  const map = new Map<string, { code: string; serial: number; ticket_type_id: string }>();
  // URL bornée : lots de 150 identifiants
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const { data, error } = await admin()
      .from("tickets")
      .select("id, code, serial, ticket_type_id")
      .eq("event_id", eventId)
      .in("id", chunk);
    if (error) dbError("loadTicketsByIds", error);
    for (const t of (data ?? []) as { id: string; code: string; serial: number; ticket_type_id: string }[]) {
      map.set(t.id, t);
    }
  }
  return map;
}

export async function toScanLogs(eventId: string, rows: ScanRow[]): Promise<ScanLogDTO[]> {
  const lk = await loadLookups(
    eventId,
    rows.map((r) => r.ticket_id).filter((id): id is string => !!id),
  );
  return rows.map((r) => {
    const t = r.ticket_id ? lk.tickets.get(r.ticket_id) : undefined;
    const type = t ? lk.types.get(t.ticket_type_id) : undefined;
    return {
      id: String(r.id),
      result: r.result,
      createdAt: r.created_at,
      scannerLabel: (r.scanner_id && lk.scanners.get(r.scanner_id)) || "—",
      ...(r.source ? { source: r.source } : {}),
      ticket: t ? { code: t.code, serial: t.serial, typeName: type?.name ?? "—", color: type?.color ?? "#7C5CFF" } : null,
    };
  });
}

export async function listSales(eventId: string): Promise<SaleDTO[]> {
  const rows = await fetchAll<SaleRow>("listSales", (from, to) =>
    admin()
      .from("sales")
      .select(SALE_COLUMNS)
      .eq("event_id", eventId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  const lk = await loadLookups(
    eventId,
    rows.map((r) => r.ticket_id),
  );
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    scannerLabel: (r.scanner_id && lk.scanners.get(r.scanner_id)) || "—",
    typeName: lk.types.get(r.ticket_type_id)?.name ?? "—",
    amount: r.amount,
    paymentMethod: r.payment_method,
    paymentRef: r.payment_ref,
    buyerName: r.buyer_name,
    buyerPhone: r.buyer_phone,
    ticketCode: lk.tickets.get(r.ticket_id)?.code ?? "",
  }));
}
