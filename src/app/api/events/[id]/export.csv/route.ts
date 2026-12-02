import type { NextRequest } from "next/server";
import { formatEventDate } from "@/lib/format";
import { requireEventOwner } from "@/server/auth";
import { toCsv } from "@/server/csv";
import { admin, fetchAll } from "@/server/db";
import { loadTicketTypes } from "@/server/events";
import { dbError, handle } from "@/server/http";
import type { TicketRow } from "@/server/rows";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

const STATUS_FR = { valid: "Valide", used: "Utilisé", void: "Annulé" } as const;
const ORIGIN_FR = { batch: "Lot", resale: "Revente", online: "En ligne" } as const;
const KIND_FR = { paid: "Payant", invite: "Invitation" } as const;

// GET /api/events/:id/export.csv -> text/csv (tickets + statut), Excel FR
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);

  const [tickets, types, scannersRes] = await Promise.all([
    fetchAll<TicketRow>("export:tickets", (from, to) =>
      admin()
        .from("tickets")
        .select("id, event_id, ticket_type_id, serial, code, status, origin, buyer_name, buyer_phone, used_at, used_by, created_at")
        .eq("event_id", event.id)
        .order("serial")
        .range(from, to),
    ),
    loadTicketTypes([event.id]),
    admin().from("scanners").select("id, label").eq("event_id", event.id),
  ]);
  if (scannersRes.error) dbError("export:scanners", scannersRes.error);

  const typeMap = new Map((types.get(event.id) ?? []).map((t) => [t.id, t]));
  const scannerMap = new Map((scannersRes.data ?? []).map((s: { id: string; label: string }) => [s.id, s.label]));

  const csv = toCsv(
    ["N° de série", "Code", "Catégorie", "Type", "Prix (FCFA)", "Statut", "Origine", "Acheteur", "Téléphone", "Entré le", "Portail"],
    tickets.map((t) => {
      const type = typeMap.get(t.ticket_type_id);
      return [
        t.serial,
        t.code,
        type?.name ?? "",
        type ? KIND_FR[type.kind] : "",
        type?.price ?? "",
        STATUS_FR[t.status],
        ORIGIN_FR[t.origin],
        t.buyer_name,
        t.buyer_phone,
        t.used_at ? formatEventDate(t.used_at) : "",
        t.used_by ? (scannerMap.get(t.used_by) ?? "") : "",
      ];
    }),
  );

  const slug = event.name.normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tickets-${slug || "evenement"}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
});
