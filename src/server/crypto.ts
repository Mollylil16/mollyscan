import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/**
 * Primitives anti-fraude (voir ARCHITECTURE.md, « Anti-fraude »).
 *  - code ticket : 10 caractères base32 Crockford aléatoires ;
 *  - charge utile QR : `MS1.{code}.{sig}`, sig = base64url(HMAC-SHA256(secret, "{event_id}.{code}"))[0..16] ;
 *  - code d'accès scanneur : 8 caractères Crockford, stocké en HMAC (poivre serveur) ;
 *  - jeton imprimeur : 32 octets aléatoires, stocké haché (SHA-256).
 */

export const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const TICKET_CODE_LENGTH = 10;
export const ACCESS_CODE_LENGTH = 8;
export const QR_PREFIX = "MS1";
const SIG_LENGTH = 16;

const TICKET_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{10}$/;
const ACCESS_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const SIG_RE = /^[A-Za-z0-9_-]{16}$/;
const PRINT_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/**
 * Chaîne Crockford aléatoire. 32 divise 256 : `octet & 31` est uniforme, donc sans biais.
 */
export function randomCrockford(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += CROCKFORD_ALPHABET[bytes[i] & 31];
  return out;
}

export function generateTicketCode(): string {
  return randomCrockford(TICKET_CODE_LENGTH);
}

/** `count` codes distincts entre eux (l'unicité globale est garantie par la base). */
export function generateTicketCodes(count: number): string[] {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(generateTicketCode());
  return [...codes];
}

export function isTicketCode(code: string): boolean {
  return TICKET_CODE_RE.test(code);
}

/**
 * Normalisation Crockford d'une saisie humaine : majuscules, séparateurs retirés,
 * O→0, I/L→1 (U n'est jamais émis, il reste invalide).
 */
export function normalizeCrockford(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\-_.·]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

// ---------- Signature QR ----------

export function signTicket(eventId: string, code: string, secret: string = env.ticketSigningSecret()): string {
  return createHmac("sha256", secret).update(`${eventId}.${code}`).digest("base64url").slice(0, SIG_LENGTH);
}

export function ticketQrPayload(eventId: string, code: string, secret?: string): string {
  return `${QR_PREFIX}.${code}.${signTicket(eventId, code, secret)}`;
}

/** Comparaison en temps constant. */
export function verifyTicketSignature(eventId: string, code: string, sig: string, secret?: string): boolean {
  if (!SIG_RE.test(sig)) return false;
  const expected = Buffer.from(signTicket(eventId, code, secret), "utf8");
  const given = Buffer.from(sig, "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export type ParsedScanPayload =
  | { kind: "qr"; code: string; sig: string }
  | { kind: "manual"; code: string }
  | null;

/**
 * Interprète le contenu scanné : QR signé `MS1.{code}.{sig}`, ou code saisi à la main
 * (insensible à la casse, tolère espaces/tirets et les confusions O/0, I/1, L/1).
 * Renvoie null si la forme est invalide (aucun accès base nécessaire).
 */
export function parseScanPayload(raw: string): ParsedScanPayload {
  const value = raw.trim();
  if (!value || value.length > 512) return null;

  if (value.slice(0, QR_PREFIX.length + 1).toUpperCase() === `${QR_PREFIX}.`) {
    const parts = value.split(".");
    if (parts.length !== 3) return null;
    const code = normalizeCrockford(parts[1]);
    const sig = parts[2];
    if (!TICKET_CODE_RE.test(code) || !SIG_RE.test(sig)) return null;
    return { kind: "qr", code, sig };
  }

  const code = normalizeCrockford(value);
  return TICKET_CODE_RE.test(code) ? { kind: "manual", code } : null;
}

// ---------- Codes d'accès scanneur ----------

export function generateAccessCode(): string {
  return randomCrockford(ACCESS_CODE_LENGTH);
}

/** Affichage « XXXX-XXXX ». */
export function formatAccessCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Saisie scanneur → forme canonique, ou null si invalide. */
export function normalizeAccessCode(input: string): string | null {
  const code = normalizeCrockford(input);
  return ACCESS_CODE_RE.test(code) ? code : null;
}

export function hashAccessCode(code: string, pepper: string = env.accessCodePepper()): string {
  return createHmac("sha256", pepper).update(`scanner:${code}`).digest("hex");
}

// ---------- Jetons de commande en ligne ----------

/**
 * Jeton d'accès public d'une commande (/commande/:token) : HMAC-SHA256(TICKET_SIGNING_SECRET,
 * "order:{order_id}") en base64url (43 car.). Recalculable par le serveur seul (l'organisateur peut
 * renvoyer le lien à tout moment) sans jamais stocker le jeton : la base n'en garde que le SHA-256.
 * Le préfixe « order: » sépare ce domaine de la signature des QR. Changer le secret invalide les liens.
 */
export function orderToken(orderId: string, secret: string = env.ticketSigningSecret()): string {
  return createHmac("sha256", secret).update(`order:${orderId}`).digest("base64url");
}

export function isOrderToken(token: string): boolean {
  return PRINT_TOKEN_RE.test(token);
}

// ---------- Jetons imprimeur ----------

export function generatePrintToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isPrintToken(token: string): boolean {
  return PRINT_TOKEN_RE.test(token);
}

/** 256 bits d'entropie : un SHA-256 simple suffit (pas de poivre nécessaire). */
export function hashPrintToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
