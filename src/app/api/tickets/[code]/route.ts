import type { NextRequest } from "next/server";
import type { PublicTicketDTO } from "@/types/contracts";
import { isTicketCode, normalizeCrockford, ticketQrPayload } from "@/server/crypto";
import { admin, signPaths } from "@/server/db";
import { dbError, handle, json, notFound } from "@/server/http";

type Ctx = { params: Promise<{ code: string }> };

// GET /api/tickets/:code -> PublicTicketDTO  (public : page /t/[code])
// Ne renvoie que les champs prévus par PublicTicketDTO (jamais téléphone, scanneur, ids internes).
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { code: raw } = await ctx.params;
  const code = normalizeCrockford(raw);
  if (!isTicketCode(code)) throw notFound("Ticket introuvable.");

  const { data: ticket, error } = await admin()
    .from("tickets")
    .select("event_id, ticket_type_id, serial, code, status, buyer_name")
    .eq("code", code)
    .maybeSingle();
  if (error) dbError("public_ticket", error);
  if (!ticket) throw notFound("Ticket introuvable.");
  const t = ticket as {
    event_id: string;
    ticket_type_id: string;
    serial: number;
    code: string;
    status: PublicTicketDTO["status"];
    buyer_name: string | null;
  };

  const [typeRes, eventRes] = await Promise.all([
    admin().from("ticket_types").select("name, kind, price, color").eq("id", t.ticket_type_id).single(),
    admin().from("events").select("name, venue, starts_at, ticket_bg_path").eq("id", t.event_id).single(),
  ]);
  if (typeRes.error) dbError("public_ticket:type", typeRes.error);
  if (eventRes.error) dbError("public_ticket:event", eventRes.error);
  const type = typeRes.data as { name: string; kind: PublicTicketDTO["kind"]; price: number | null; color: string };
  const event = eventRes.data as { name: string; venue: string; starts_at: string; ticket_bg_path: string | null };
  const urls = await signPaths([event.ticket_bg_path]);

  const dto: PublicTicketDTO = {
    code: t.code,
    serial: t.serial,
    status: t.status,
    qrPayload: ticketQrPayload(t.event_id, t.code),
    typeName: type.name,
    kind: type.kind,
    price: type.price,
    color: type.color,
    buyerName: t.buyer_name,
    event: {
      name: event.name,
      venue: event.venue,
      startsAt: event.starts_at,
      ticketBgUrl: event.ticket_bg_path ? (urls.get(event.ticket_bg_path) ?? null) : null,
    },
  };
  return json(dto);
});
