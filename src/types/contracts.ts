/**
 * Contrats d'API partagés entre backend (src/app/api, src/server) et frontend.
 * Toute route renvoie du JSON. En cas d'erreur : HTTP 4xx/5xx + ApiError.
 * Montants en FCFA, entiers. Dates en ISO 8601 (UTC).
 */

export type ApiError = { error: { code: string; message: string } };

// ---------- Domaine ----------

export type TicketKind = "paid" | "invite";
export type TicketStatus = "valid" | "used" | "void";
export type TicketOrigin = "batch" | "resale";
export type EventStatus = "draft" | "published";
export type ScanResultCode = "ok" | "already_used" | "invalid" | "wrong_event" | "void";
export type PaymentMethod = "wave" | "cash";

export interface TicketTypeDTO {
  id: string;
  name: string;
  kind: TicketKind;
  /** null pour les invitations */
  price: number | null;
  quantity: number;
  color: string; // hex, ex. "#7C5CFF"
  sort: number;
}

export interface EventDTO {
  id: string;
  name: string;
  venue: string;
  startsAt: string;
  description: string | null;
  status: EventStatus;
  allowResale: boolean;
  resaleLimit: number | null;
  /** URLs signées (courte durée) ou null si pas encore d'affiche */
  posterUrl: string | null;
  ticketBgUrl: string | null;
  ticketTypes: TicketTypeDTO[];
  createdAt: string;
}

export interface TicketTypeStats {
  ticketTypeId: string;
  name: string;
  kind: TicketKind;
  color: string;
  issued: number; // batch + resale
  resold: number;
  scanned: number;
  voided: number;
}

export interface EventStatsDTO {
  totalIssued: number;
  totalScanned: number;
  totalVoided: number;
  resaleCount: number;
  resaleRevenue: { wave: number; cash: number; total: number };
  byType: TicketTypeStats[];
  /** entrées par tranche de 15 min, pour le graphique d'affluence */
  entriesTimeline: { bucket: string; count: number }[];
  byScanner: { scannerId: string; label: string; scans: number; sales: number; cash: number; wave: number }[];
}

export interface ScanLogDTO {
  id: string;
  result: ScanResultCode;
  createdAt: string;
  scannerLabel: string;
  ticket: { code: string; serial: number; typeName: string; color: string } | null;
}

export interface SaleDTO {
  id: string;
  createdAt: string;
  scannerLabel: string;
  typeName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentRef: string | null;
  buyerName: string | null;
  buyerPhone: string;
  ticketCode: string;
}

export interface ScannerDTO {
  id: string;
  label: string;
  canResell: boolean;
  active: boolean;
  lastSeenAt: string | null;
  createdAt: string;
}

// ---------- Organisateur (session Supabase) ----------

// POST /api/events  -> { event: EventDTO }
export interface CreateEventInput {
  name: string; // 2..120
  venue: string; // 2..160
  startsAt: string; // ISO
  description?: string | null; // <= 2000
  allowResale: boolean;
  resaleLimit?: number | null;
  ticketTypes: {
    name: string; // 1..40
    kind: TicketKind;
    price: number | null; // entier > 0 si paid, null si invite
    quantity: number; // 1..5000 ; total événement <= 10000
    color?: string;
  }[];
}

// GET /api/events -> { events: (EventDTO & { totalIssued: number; totalScanned: number })[] }
// GET /api/events/:id -> { event: EventDTO }
// PATCH /api/events/:id  (draft uniquement pour ticketTypes) -> { event: EventDTO }
export type UpdateEventInput = Partial<CreateEventInput>;

// POST /api/events/:id/poster -> { event: EventDTO }
// Le frontend a déjà uploadé les fichiers dans le bucket "posters" sous `${userId}/${eventId}/...`
export interface AttachPosterInput {
  posterPath: string;
  ticketBgPath: string; // PNG/JPEG 1080x1920 composé côté client
}

// POST /api/events/:id/generate -> { event: EventDTO; generated: number }
// Crée les tickets batch. Erreur 409 si déjà générés, 400 si pas d'affiche.

// GET /api/events/:id/stats -> EventStatsDTO
// GET /api/events/:id/scans?result=&cursor= -> { items: ScanLogDTO[]; nextCursor: string | null }
// GET /api/events/:id/sales -> { items: SaleDTO[] }
// GET /api/events/:id/export.csv -> text/csv (tickets + statut)

// GET  /api/events/:id/scanners -> { items: ScannerDTO[] }
// POST /api/events/:id/scanners -> { scanner: ScannerDTO; accessCode: string }  (code affiché UNE fois)
export interface CreateScannerInput {
  label: string;
  canResell: boolean;
}
// PATCH /api/events/:id/scanners/:scannerId -> { scanner: ScannerDTO }
export interface UpdateScannerInput {
  active?: boolean;
  canResell?: boolean;
  label?: string;
}

// GET /api/events/:id/tickets.pdf?layout=a4|single&type=<ticketTypeId>  -> application/pdf
// POST /api/events/:id/print-links -> { url: string; expiresAt: string }
export interface CreatePrintLinkInput {
  expiresInHours?: number; // défaut 72, max 168
}
// GET /api/print/:token -> { event: { name, venue, startsAt }; totalTickets: number; byType: {name,count}[] }
// GET /api/print/:token/pdf?layout=a4|single -> application/pdf (sans compte)

// POST /api/events/:id/tickets/:code/void -> { ok: true }

// ---------- Scanneur (cookie de session httpOnly) ----------

// POST /api/scanner/login -> ScannerSessionDTO  (429 si trop de tentatives)
export interface ScannerLoginInput {
  accessCode: string;
}
// POST /api/scanner/logout -> { ok: true }
// GET  /api/scanner/me -> ScannerSessionDTO
export interface ScannerSessionDTO {
  scanner: { id: string; label: string; canResell: boolean };
  event: {
    id: string;
    name: string;
    venue: string;
    startsAt: string;
    ticketBgUrl: string | null;
    allowResale: boolean;
  };
  progress: { issued: number; scanned: number };
  /** catégories vendables sur place (paid uniquement), vide si pas de droit de revente */
  sellableTypes: { id: string; name: string; price: number; color: string; remaining: number | null }[];
}

// POST /api/scanner/scan -> ScanResponseDTO
export interface ScanInput {
  /** contenu brut du QR (MS1.code.sig) OU code ticket saisi à la main */
  payload: string;
}
export interface ScanResponseDTO {
  result: ScanResultCode;
  message: string; // texte FR prêt à afficher
  ticket: {
    code: string;
    serial: number;
    typeName: string;
    kind: TicketKind;
    color: string;
    buyerName: string | null;
  } | null;
  /** si already_used */
  firstUsedAt: string | null;
  firstUsedBy: string | null;
  progress: { issued: number; scanned: number };
}

// GET /api/scanner/history?limit=50 -> { items: ScanLogDTO[] }

// POST /api/scanner/sell -> SellResponseDTO   (403 si pas de droit de revente)
export interface SellInput {
  ticketTypeId: string;
  buyerName?: string | null;
  buyerPhone: string; // format international, ex. 221771234567
  paymentMethod: PaymentMethod;
  paymentRef?: string | null; // requis si wave
}
export interface SellResponseDTO {
  ticket: { code: string; serial: number; typeName: string; url: string };
  whatsappUrl: string; // https://wa.me/<phone>?text=...
}

// ---------- Public ----------

// GET /api/tickets/:code -> PublicTicketDTO  (page /t/[code])
export interface PublicTicketDTO {
  code: string;
  serial: number;
  status: TicketStatus;
  qrPayload: string;
  typeName: string;
  kind: TicketKind;
  price: number | null;
  color: string;
  buyerName: string | null;
  event: { name: string; venue: string; startsAt: string; ticketBgUrl: string | null };
}
