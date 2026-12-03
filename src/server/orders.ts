import "server-only";

import { randomUUID } from "node:crypto";
import { DEFAULT_WAVE_NUMBER, formatFCFA, normalizePhone, ORDER_TTL_HOURS } from "@/lib/format";
import type {
  CreateOrderInput,
  OnlineTypeDTO,
  OrderDTO,
  OrderStatus,
  PublicEventDTO,
  PublicOrderDTO,
  TicketStatus,
  UpdateOnlineSalesInput,
} from "@/types/contracts";
import { generateTicketCodes, hashPrintToken, isOrderToken, orderToken, ticketQrPayload } from "./crypto";
import { admin, signPaths } from "./db";
import { env } from "./env";
import { aspectOf, loadTicketTypes } from "./events";
import { conflict, dbError, HttpError, notFound } from "./http";
import { rateLimit } from "./rate-limit";
import { EVENT_COLUMNS, type EventRow } from "./rows";
import { normalizeWaveRef } from "./scanner";
import { organizerCard } from "./showcase";

/**
 * Vente en ligne, paiement Wave manuel : l'acheteur paie sur le numéro Wave de l'événement, saisit la
 * référence de transaction ; l'organisateur vérifie sur son relevé puis confirme (création des billets)
 * ou rejette. Les commandes en attente réservent le quota ORDER_TTL_HOURS, puis expirent.
 * Lien public d'une commande : /commande/{orderToken(id)} (voir crypto.ts), seule clé d'accès.
 */

const SLUG_RE = /^[a-z0-9-]{3,60}$/;

interface OrderRow {
  id: string;
  event_id: string;
  ticket_type_id: string;
  quantity: number;
  amount: number;
  buyer_name: string;
  buyer_phone: string;
  wave_ref: string;
  status: OrderStatus;
  created_at: string;
  decided_at: string | null;
}
const ORDER_COLUMNS =
  "id, event_id, ticket_type_id, quantity, amount, buyer_name, buyer_phone, wave_ref, status, created_at, decided_at";

/** Statut affiché : une commande en attente au-delà du délai est « expirée » (expiration paresseuse en base). */
export function effectiveStatus(status: OrderStatus, createdAt: string, now = Date.now()): OrderStatus {
  return status === "pending" && now - new Date(createdAt).getTime() >= ORDER_TTL_HOURS * 3600_000 ? "expired" : status;
}

export function orderUrl(orderId: string): string {
  return `${env.appUrl()}/commande/${orderToken(orderId)}`;
}

const ERRORS: Record<string, () => HttpError> = {
  not_found: () => notFound("Commande ou événement introuvable."),
  closed: () => conflict("La vente en ligne est fermée pour cet événement.", "sales_closed"),
  invalid_type: () => new HttpError(400, "invalid_type", "Catégorie non disponible en ligne."),
  invalid_quantity: () => new HttpError(400, "invalid_quantity", "Quantité invalide (1 à 10)."),
  invalid_payment_ref: () => new HttpError(400, "invalid_payment_ref", "Référence Wave invalide (4 à 40 lettres ou chiffres)."),
  wave_ref_used: () => conflict("Cette référence Wave a déjà été utilisée.", "wave_ref_used"),
  sold_out: () => conflict("Plus assez de places en ligne pour cette catégorie.", "sold_out"),
  already_rejected: () => conflict("Cette commande a été rejetée.", "already_rejected"),
  already_confirmed: () => conflict("Cette commande est déjà confirmée.", "already_confirmed"),
  not_published: () => conflict("Générez les tickets avant d'ouvrir la vente en ligne.", "not_published"),
  invalid_quota: () => new HttpError(400, "invalid_quota", "Quota en ligne invalide (0 à 5000, payant uniquement)."),
  quota_below_sold: () => conflict("Un quota ne peut pas descendre sous les places déjà vendues ou réservées.", "quota_below_sold"),
};

function fail(res: { error?: string }): never {
  throw (ERRORS[res.error ?? ""] ?? (() => new HttpError(400, res.error ?? "error", "Opération impossible.")))();
}

// ---------- Public ----------

async function eventBySlug(slug: string): Promise<EventRow> {
  if (!SLUG_RE.test(slug)) throw notFound("Événement introuvable.");
  const { data, error } = await admin().from("events").select(EVENT_COLUMNS).eq("slug", slug).maybeSingle<EventRow>();
  if (error) dbError("eventBySlug", error);
  if (!data || !data.online_sales_enabled || data.status !== "published" || new Date(data.starts_at).getTime() <= Date.now()) {
    throw notFound("Vente en ligne indisponible pour cet événement.");
  }
  return data;
}

export async function loadOnlineTypes(eventId: string, eventBgPath: string | null = null): Promise<OnlineTypeDTO[]> {
  const [types, avail] = await Promise.all([
    loadTicketTypes([eventId]),
    admin().rpc("online_availability", { p_event_id: eventId, p_ttl_hours: ORDER_TTL_HOURS }),
  ]);
  if (avail.error) dbError("online_availability", avail.error);
  const remaining = new Map(
    ((avail.data ?? []) as { ticket_type_id: string; remaining: number }[]).map((a) => [a.ticket_type_id, a.remaining]),
  );
  const list = (types.get(eventId) ?? []).filter((t) => t.kind === "paid" && t.price !== null && t.online_quantity > 0);
  const urls = await signPaths([eventBgPath, ...list.map((t) => t.ticket_bg_path)]);
  return list.map((t) => {
    const bg = t.ticket_bg_path ?? eventBgPath;
    return {
      id: t.id,
      name: t.name,
      price: t.price as number,
      color: t.color,
      // Le vrai stock n'est jamais exposé au public : plafonné à 10 (= quantité max par commande).
      remaining: Math.min(10, remaining.get(t.id) ?? 0),
      ticketBgUrl: bg ? (urls.get(bg) ?? null) : null,
      bgAspect: t.ticket_bg_path ? aspectOf(t) : null,
    };
  });
}

export async function getPublicEvent(slug: string): Promise<PublicEventDTO> {
  const event = await eventBySlug(slug);
  const [urls, types, organizer] = await Promise.all([
    signPaths([event.poster_path, event.ticket_bg_path]),
    loadOnlineTypes(event.id, event.ticket_bg_path),
    organizerCard(event.organizer_id),
  ]);
  return {
    slug: event.slug,
    name: event.name,
    venue: event.venue,
    startsAt: event.starts_at,
    description: event.description,
    posterUrl: event.poster_path ? (urls.get(event.poster_path) ?? null) : null,
    ticketBgUrl: event.ticket_bg_path ? (urls.get(event.ticket_bg_path) ?? null) : null,
    waveNumber: event.wave_number ?? DEFAULT_WAVE_NUMBER,
    wavePayLink: event.wave_pay_link ?? null,
    types,
    city: event.city,
    ...(organizer ? { organizer } : {}),
  };
}

/** Normalisation des entrées d'une commande (exportée pour les tests). */
export function normalizeOrderInput(input: CreateOrderInput) {
  const waveRef = normalizeWaveRef(input.waveRef);
  if (!waveRef) throw ERRORS.invalid_payment_ref();
  const phone = normalizePhone(input.buyerPhone);
  if (!/^[0-9]{8,15}$/.test(phone)) throw new HttpError(400, "invalid_phone", "Numéro WhatsApp invalide.");
  return { waveRef, phone, buyerName: input.buyerName.trim().replace(/\s+/g, " ") };
}

export async function createPublicOrder(slug: string, input: CreateOrderInput, ip: string): Promise<PublicOrderDTO> {
  await rateLimit(`order:ip:${ip}`, 10, 600, "Trop de commandes depuis ce réseau. Réessayez dans quelques minutes.");
  const { waveRef, phone, buyerName } = normalizeOrderInput(input);
  await rateLimit(`order:phone:${phone}`, 5, 3600, "Trop de commandes pour ce numéro. Réessayez plus tard.");
  const event = await eventBySlug(slug);

  const id = randomUUID();
  const { data, error } = await admin().rpc("create_order", {
    p_order_id: id,
    p_event_id: event.id,
    p_ticket_type_id: input.ticketTypeId,
    p_quantity: input.quantity,
    p_buyer_name: buyerName,
    p_buyer_phone: phone,
    p_wave_ref: waveRef,
    p_token_hash: hashPrintToken(orderToken(id)),
    p_idempotency_key: input.idempotencyKey ?? null,
    p_ttl_hours: ORDER_TTL_HOURS,
  });
  if (error) {
    // course rare sur l'index unique (réf. ou clé) malgré le verrou : même réponse métier
    if (error.code === "23505") throw ERRORS.wave_ref_used();
    dbError("create_order", error);
  }
  const res = data as { error?: string; orderId?: string };
  if (res.error) fail(res);
  return getPublicOrder(orderToken(res.orderId!));
}

export async function getPublicOrder(token: string): Promise<PublicOrderDTO> {
  if (!isOrderToken(token)) throw notFound("Commande introuvable.");
  const { data: order, error } = await admin()
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("token_hash", hashPrintToken(token))
    .maybeSingle<OrderRow>();
  if (error) dbError("public_order", error);
  if (!order) throw notFound("Commande introuvable.");

  const [eventRes, typeRes, ticketsRes] = await Promise.all([
    admin().from("events").select("name, venue, starts_at, ticket_bg_path").eq("id", order.event_id).single(),
    admin().from("ticket_types").select("name, ticket_bg_path, bg_aspect").eq("id", order.ticket_type_id).single(),
    order.status === "confirmed"
      ? admin().from("tickets").select("code, serial, status").eq("order_id", order.id).order("serial")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (eventRes.error) dbError("public_order:event", eventRes.error);
  if (typeRes.error) dbError("public_order:type", typeRes.error);
  if (ticketsRes.error) dbError("public_order:tickets", ticketsRes.error);
  const event = eventRes.data as { name: string; venue: string; starts_at: string; ticket_bg_path: string | null };
  const type = typeRes.data as { name: string; ticket_bg_path: string | null; bg_aspect: number | string | null };
  // fond résolu : créa de la catégorie sinon fond de l'événement
  const bgPath = type.ticket_bg_path ?? event.ticket_bg_path;
  const urls = await signPaths([bgPath]);

  return {
    token,
    status: effectiveStatus(order.status, order.created_at),
    createdAt: order.created_at,
    event: {
      name: event.name,
      venue: event.venue,
      startsAt: event.starts_at,
      ticketBgUrl: bgPath ? (urls.get(bgPath) ?? null) : null,
      bgAspect: type.ticket_bg_path ? aspectOf(type) : null,
    },
    typeName: type.name,
    quantity: order.quantity,
    amount: order.amount,
    buyerName: order.buyer_name,
    tickets: ((ticketsRes.data ?? []) as { code: string; serial: number; status: TicketStatus }[]).map((t) => ({
      code: t.code,
      serial: t.serial,
      status: t.status,
      // QR seulement pour un billet encore valable d'une commande confirmée
      qrPayload: t.status === "valid" ? ticketQrPayload(order.event_id, t.code) : "",
    })),
  };
}

// ---------- Organisateur ----------

async function toOrderDTOs(eventId: string, rows: OrderRow[]): Promise<OrderDTO[]> {
  const types = new Map(((await loadTicketTypes([eventId])).get(eventId) ?? []).map((t) => [t.id, t.name]));
  return rows.map((o) => ({
    id: o.id,
    status: effectiveStatus(o.status, o.created_at),
    createdAt: o.created_at,
    decidedAt: o.decided_at,
    typeName: types.get(o.ticket_type_id) ?? "—",
    quantity: o.quantity,
    amount: o.amount,
    waveRef: o.wave_ref,
    buyerName: o.buyer_name,
    buyerPhone: o.buyer_phone,
    orderUrl: orderUrl(o.id),
  }));
}

export async function listOrders(eventId: string, status?: OrderStatus): Promise<OrderDTO[]> {
  const { data, error } = await admin()
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) dbError("orders:list", error);
  const items = await toOrderDTOs(eventId, (data ?? []) as OrderRow[]);
  return status ? items.filter((o) => o.status === status) : items;
}

async function loadOrder(eventId: string, orderId: string): Promise<OrderRow> {
  const { data, error } = await admin()
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .eq("event_id", eventId)
    .maybeSingle<OrderRow>();
  if (error) dbError("orders:read", error);
  if (!data) throw notFound("Commande introuvable.");
  return data;
}

export async function confirmOrder(event: EventRow, orderId: string, userId: string): Promise<{ order: OrderDTO; whatsappUrl: string }> {
  const current = await loadOrder(event.id, orderId);
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await admin().rpc("confirm_order", {
      p_order_id: orderId,
      p_event_id: event.id,
      p_decided_by: userId,
      p_codes: generateTicketCodes(current.quantity),
      p_ttl_hours: ORDER_TTL_HOURS,
    });
    if (error) {
      if (error.code === "23505" && attempt < 3) continue; // collision de code : nouveaux codes
      dbError("confirm_order", error);
    }
    const res = data as { error?: string };
    if (res.error) fail(res);
    break;
  }
  const [order] = await toOrderDTOs(event.id, [await loadOrder(event.id, orderId)]);
  const text = [
    `Bonjour ${order.buyerName}, votre paiement Wave est confirmé.`,
    `« ${event.name} » : ${order.quantity} × ${order.typeName} (${formatFCFA(order.amount)}).`,
    `Vos billets : ${order.orderUrl}`,
    "Présentez le QR code de chaque billet à l'entrée.",
  ].join("\n");
  return { order, whatsappUrl: `https://wa.me/${order.buyerPhone}?text=${encodeURIComponent(text)}` };
}

export async function rejectOrder(event: EventRow, orderId: string, userId: string): Promise<OrderDTO> {
  await loadOrder(event.id, orderId);
  const { data, error } = await admin().rpc("reject_order", { p_order_id: orderId, p_event_id: event.id, p_decided_by: userId });
  if (error) dbError("reject_order", error);
  const res = data as { error?: string };
  if (res.error) fail(res);
  const [order] = await toOrderDTOs(event.id, [await loadOrder(event.id, orderId)]);
  return order;
}

export async function setOnlineSales(event: EventRow, input: UpdateOnlineSalesInput): Promise<void> {
  const { data, error } = await admin().rpc("set_online_sales", {
    p_event_id: event.id,
    p_enabled: input.enabled,
    p_quotas: input.quotas.map((q) => ({ ticket_type_id: q.ticketTypeId, online_quantity: q.onlineQuantity })),
    p_ttl_hours: ORDER_TTL_HOURS,
  });
  if (error) dbError("set_online_sales", error);
  const res = data as { error?: string };
  if (res.error) fail(res);
}
