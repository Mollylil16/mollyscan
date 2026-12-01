import type { NextRequest } from "next/server";
import type { PublicTicketDTO } from "@/types/contracts";
import { isTicketCode, normalizeCrockford, ticketQrPayload } from "@/server/crypto";
import { admin, signPaths } from "@/server/db";
import { clientIp, dbError, handle, json, notFound } from "@/server/http";
import { initials } from "@/server/public-ticket";
import { rateLimit } from "@/server/rate-limit";

type Ctx = { params: Promise<{ code: string }> };

/**
 * GET /api/tickets/:code -> PublicTicketDTO  (public : page /t/[code], tickets vendus sur place)
 *  - 404 pour les tickets du lot imprimé : ils n'ont pas de version numérique (sinon quiconque lit
 *    le code sous un QR pourrait en tirer une copie scannable) ;
 *  - nom de l'acheteur réduit aux initiales, jamais de téléphone ni d'identifiant interne ;
 *  - qrPayload vide tant que le ticket n'est pas « valid » (utilisé ou annulé : rien à présenter) ;
 *  - 60 consultations par minute et par IP.
 */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await rateLimit(`ticket:ip:${clientIp(req)}`, 60, 60);
  const { code: raw } = await ctx.params;
  const code = normalizeCrockford(raw);
  if (!isTicketCode(code)) throw notFound("Ticket introuvable.");

  const { data: ticket, error } = await admin()
    .from("tickets")
    .select("event_id, ticket_type_id, serial, code, status, origin, buyer_name")
    .eq("code", code)
    .maybeSingle();
  if (error) dbError("public_ticket", error);
  const t = ticket as {
    event_id: string;
    ticket_type_id: string;
    serial: number;
    code: string;
    status: PublicTicketDTO["status"];
    origin: "batch" | "resale";
    buyer_name: string | null;
  } | null;
  if (!t || t.origin !== "resale") throw notFound("Ticket introuvable.");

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
    qrPayload: t.status === "valid" ? ticketQrPayload(t.event_id, t.code) : "",
    typeName: type.name,
    kind: type.kind,
    price: type.price,
    color: type.color,
    buyerName: initials(t.buyer_name),
    event: {
      name: event.name,
      venue: event.venue,
      startsAt: event.starts_at,
      ticketBgUrl: event.ticket_bg_path ? (urls.get(event.ticket_bg_path) ?? null) : null,
    },
  };
  return json(dto);
});
