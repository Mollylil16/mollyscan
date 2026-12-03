import "server-only";

import { DEFAULT_WAVE_NUMBER, formatFCFA, formatSerial, formatTime, normalizePhone } from "@/lib/format";
import type {
  ScannerDTO,
  ScanResponseDTO,
  ScanResultCode,
  ScannerSessionDTO,
  ScanSource,
  SellInput,
  SellResponseDTO,
} from "@/types/contracts";
import { generateTicketCode, parseScanPayload, verifyTicketSignature } from "./crypto";
import { admin, signPaths } from "./db";
import { env } from "./env";
import { loadProgress, loadTicketTypes } from "./events";
import { conflict, dbError, forbidden, HttpError } from "./http";
import type { EventRow, ScannerRow } from "./rows";

export function toScannerDTO(s: ScannerRow): ScannerDTO {
  return {
    id: s.id,
    label: s.label,
    canResell: s.can_resell,
    active: s.active,
    lastSeenAt: s.last_seen_at,
    createdAt: s.created_at,
  };
}

// ---------- Session ----------

export async function buildScannerSession(scanner: ScannerRow, event: EventRow): Promise<ScannerSessionDTO> {
  const [urls, progress, types] = await Promise.all([
    signPaths([event.ticket_bg_path]),
    loadProgress([event.id]),
    loadTicketTypes([event.id]),
  ]);
  const p = progress.get(event.id) ?? { issued: 0, scanned: 0, resold: 0 };
  const canSell = scanner.can_resell && event.allow_resale && event.status === "published";
  const remaining = event.resale_limit === null ? null : Math.max(0, event.resale_limit - p.resold);

  return {
    scanner: { id: scanner.id, label: scanner.label, canResell: scanner.can_resell },
    event: {
      id: event.id,
      name: event.name,
      venue: event.venue,
      startsAt: event.starts_at,
      ticketBgUrl: event.ticket_bg_path ? (urls.get(event.ticket_bg_path) ?? null) : null,
      allowResale: event.allow_resale,
      waveNumber: event.wave_number ?? DEFAULT_WAVE_NUMBER,
      wavePayLink: event.wave_pay_link ?? null,
    },
    progress: { issued: p.issued, scanned: p.scanned },
    sellableTypes: canSell
      ? (types.get(event.id) ?? [])
          .filter((t) => t.kind === "paid" && t.price !== null)
          .map((t) => ({ id: t.id, name: t.name, price: t.price as number, color: t.color, remaining }))
      : [],
  };
}

// ---------- Scan ----------

const MESSAGES: Record<Exclude<ScanResultCode, "already_used">, string> = {
  ok: "Entrée validée",
  invalid: "Ticket invalide",
  wrong_event: "Ticket d'un autre événement",
  void: "Ticket annulé",
};

interface RedeemResult {
  result: ScanResultCode;
  replayed?: boolean;
  ticket: ScanResponseDTO["ticket"];
  firstUsedAt: string | null;
  firstUsedBy: string | null;
  progress: { issued: number; scanned: number };
}

/**
 * Valide une charge utile scannée.
 *  - source « camera » (défaut) : seul le QR signé `MS1.…` est accepté ; un code nu lu par la caméra
 *    (QR fabriqué contenant juste un code) est journalisé « invalid ».
 *  - source « manual » : le code nu saisi à la main est accepté (journalisé comme tel).
 * Un QR dont la signature ne correspond pas à l'événement n'est jamais validé : on regarde seulement
 * s'il s'agit d'un vrai ticket d'un autre événement (signature valide pour celui-ci) afin d'afficher
 * « autre événement » plutôt que « invalide ».
 * `attemptId` rend le scan idempotent : un nouvel essai de la MÊME lecture par le MÊME scanneur
 * répond « ok » (replayed) au lieu de « déjà utilisé ».
 */
export async function scanPayload(
  scanner: ScannerRow,
  event: EventRow,
  payload: string,
  source: ScanSource = "camera",
  attemptId: string | null = null,
): Promise<ScanResponseDTO> {
  const parsed = parseScanPayload(payload);
  let code: string | null = null;

  if (parsed?.kind === "manual") {
    if (source === "manual") code = parsed.code;
  } else if (parsed?.kind === "qr") {
    if (verifyTicketSignature(event.id, parsed.code, parsed.sig)) {
      code = parsed.code;
    } else {
      const { data, error } = await admin().from("tickets").select("event_id").eq("code", parsed.code).maybeSingle();
      if (error) dbError("scan:foreign", error);
      const foreignEventId = (data as { event_id: string } | null)?.event_id;
      if (foreignEventId && foreignEventId !== event.id && verifyTicketSignature(foreignEventId, parsed.code, parsed.sig)) {
        code = parsed.code; // redeem_ticket répondra wrong_event sans rien révéler
      }
    }
  }

  const { data, error } = await admin().rpc("redeem_ticket", {
    p_event_id: event.id,
    p_code: code,
    p_scanner_id: scanner.id,
    p_raw: payload.slice(0, 200),
    p_source: source,
    p_attempt_id: attemptId,
  });
  if (error) {
    if (error.code === "42501") throw forbidden("Accès scanneur révoqué.", "scanner_revoked");
    dbError("redeem_ticket", error);
  }
  const r = data as RedeemResult;

  const message =
    r.result === "already_used"
      ? ["Déjà utilisé", r.firstUsedAt ? formatTime(r.firstUsedAt) : null, r.firstUsedBy].filter(Boolean).join(" — ")
      : MESSAGES[r.result];

  return {
    result: r.result,
    message,
    ticket: r.ticket ?? null,
    ...(r.replayed ? { replayed: true } : {}),
    firstUsedAt: r.firstUsedAt ?? null,
    firstUsedBy: r.firstUsedBy ?? null,
    progress: r.progress,
  };
}

// ---------- Vente ----------

const SELL_ERRORS: Record<string, HttpError> = {
  forbidden: forbidden("Revente non autorisée pour cet accès.", "resale_forbidden"),
  not_published: conflict("Les tickets de cet événement ne sont pas encore générés.", "not_published"),
  invalid_type: new HttpError(400, "invalid_type", "Catégorie non vendable sur place."),
  invalid_payment_method: new HttpError(400, "invalid_payment_method", "Mode de paiement invalide."),
  payment_ref_required: new HttpError(400, "payment_ref_required", "Référence Wave requise."),
  payment_ref_used: conflict("Cette référence Wave a déjà été utilisée pour une autre vente.", "payment_ref_used"),
  invalid_payment_ref: new HttpError(400, "invalid_payment_ref", "Référence Wave invalide (4 à 40 lettres ou chiffres)."),
  idempotency_conflict: conflict("Cette vente a déjà été enregistrée par un autre accès.", "idempotency_conflict"),
  resale_limit_reached: conflict("Quota de revente atteint.", "resale_limit_reached"),
  not_found: new HttpError(404, "not_found", "Événement introuvable."),
};

/**
 * Réf. Wave normalisée avant tout contrôle d'unicité : majuscules, sans espaces, tirets, points ni
 * soulignés. « t-abc 123.x » et « TABC123X » sont la même référence. null si le format est invalide.
 */
export function normalizeWaveRef(input: string): string | null {
  const ref = input.toUpperCase().replace(/[\s\-._]/g, "");
  return /^[A-Z0-9]{4,40}$/.test(ref) ? ref : null;
}

export async function sellTicket(scanner: ScannerRow, event: EventRow, input: SellInput): Promise<SellResponseDTO> {
  if (!scanner.can_resell || !event.allow_resale) throw SELL_ERRORS.forbidden;
  let paymentRef: string | null = null;
  if (input.paymentMethod === "wave") {
    if (!input.paymentRef) throw SELL_ERRORS.payment_ref_required;
    paymentRef = normalizeWaveRef(input.paymentRef);
    if (!paymentRef) throw SELL_ERRORS.invalid_payment_ref;
  }
  const buyerPhone = normalizePhone(input.buyerPhone);
  if (buyerPhone.length < 8 || buyerPhone.length > 15) {
    throw new HttpError(400, "invalid_phone", "Numéro de téléphone invalide.");
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await admin().rpc("sell_ticket", {
      p_event_id: event.id,
      p_scanner_id: scanner.id,
      p_ticket_type_id: input.ticketTypeId,
      p_code: generateTicketCode(),
      p_buyer_name: input.buyerName ?? null,
      p_buyer_phone: buyerPhone,
      p_payment_method: input.paymentMethod,
      p_payment_ref: paymentRef,
      p_idempotency_key: input.idempotencyKey ?? null,
    });
    if (error) {
      // Collision de code ticket (2^50 combinaisons : rarissime) → nouveau code. Les ventes d'un même
      // événement sont sérialisées par verrou, la réf. Wave est donc vérifiée avant l'insertion.
      if (error.code === "23505") continue;
      dbError("sell_ticket", error);
    }
    const res = data as { error?: string; ticket?: { code: string; serial: number; typeName: string } };
    if (res.error) throw SELL_ERRORS[res.error] ?? new HttpError(400, res.error, "Vente impossible.");
    const t = res.ticket!;
    const url = `${env.appUrl()}/t/${t.code}`;
    const price = await priceOf(input.ticketTypeId);
    const text = [
      `Votre ticket pour « ${event.name} »`,
      `Catégorie : ${t.typeName}${price !== null ? ` (${formatFCFA(price)})` : ""}`,
      `${formatSerial(t.serial)} · Code ${t.code}`,
      `Présentez ce lien à l'entrée : ${url}`,
    ].join("\n");
    return {
      ticket: { code: t.code, serial: t.serial, typeName: t.typeName, url },
      whatsappUrl: `https://wa.me/${buyerPhone}?text=${encodeURIComponent(text)}`,
    };
  }
  throw new Error("sell_ticket: collisions répétées");
}

async function priceOf(ticketTypeId: string): Promise<number | null> {
  const { data } = await admin().from("ticket_types").select("price").eq("id", ticketTypeId).maybeSingle();
  return (data as { price: number | null } | null)?.price ?? null;
}
