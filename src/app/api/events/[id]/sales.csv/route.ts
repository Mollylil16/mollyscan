import type { NextRequest } from "next/server";
import { formatEventDate } from "@/lib/format";
import { requireEventOwner } from "@/server/auth";
import { toCsv } from "@/server/csv";
import { admin, fetchAll } from "@/server/db";
import { handle } from "@/server/http";
import { listSales } from "@/server/logs";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

const METHOD_FR = { wave: "Wave", cash: "Espèces" } as const;

// GET /api/events/:id/sales.csv -> text/csv (Excel FR : « ; », BOM, cellules neutralisées)
// Rapprochement avec le relevé Wave Business : réf. Wave normalisée, statut du ticket vendu
// (une vente dont le ticket est annulé n'est pas comptée dans le chiffre d'affaires des statistiques).
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);

  const [sales, tickets] = await Promise.all([
    listSales(event.id),
    fetchAll<{ code: string; status: "valid" | "used" | "void" }>("sales.csv:tickets", (from, to) =>
      admin()
        .from("tickets")
        .select("code, status")
        .eq("event_id", event.id)
        .eq("origin", "resale")
        .order("serial")
        .range(from, to),
    ),
  ]);
  const statusByCode = new Map(tickets.map((t) => [t.code, t.status]));
  const STATUS_FR = { valid: "Valide", used: "Utilisé", void: "Annulé" } as const;

  const csv = toCsv(
    ["Date", "Portail", "Catégorie", "Montant (FCFA)", "Mode", "Réf. Wave", "Acheteur", "Téléphone acheteur", "Code ticket", "Statut ticket"],
    sales.map((s) => {
      const status = statusByCode.get(s.ticketCode);
      return [
        formatEventDate(s.createdAt),
        s.scannerLabel,
        s.typeName,
        s.amount,
        METHOD_FR[s.paymentMethod],
        s.paymentRef,
        s.buyerName,
        s.buyerPhone,
        s.ticketCode,
        status ? STATUS_FR[status] : "",
      ];
    }),
  );

  const slug = event.name.normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ventes-${slug || "evenement"}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
});
