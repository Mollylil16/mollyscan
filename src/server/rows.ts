import "server-only";

import type {
  EventStatus,
  PaymentMethod,
  ScanResultCode,
  ScanSource,
  TicketKind,
  TicketOrigin,
  TicketStatus,
} from "@/types/contracts";

/** Lignes brutes de la base (snake_case), telles que renvoyées par PostgREST. */

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  venue: string;
  starts_at: string;
  description: string | null;
  poster_path: string | null;
  ticket_bg_path: string | null;
  status: EventStatus;
  allow_resale: boolean;
  resale_limit: number | null;
  ticket_seq: number;
  generated_at: string | null;
  /** numéro Wave de l'événement (chiffres), null => DEFAULT_WAVE_NUMBER */
  wave_number: string | null;
  /** lien de paiement Wave Business (https://pay.wave.com/...), sans paramètres */
  wave_pay_link: string | null;
  online_sales_enabled: boolean;
  /** identifiant public de la page de vente /e/:slug */
  slug: string;
  city: string | null;
  /** affiché dans la vitrine publique */
  listed: boolean;
  created_at: string;
}

export const EVENT_COLUMNS =
  "id, organizer_id, name, venue, starts_at, description, poster_path, ticket_bg_path, status, allow_resale, resale_limit, ticket_seq, generated_at, wave_number, wave_pay_link, online_sales_enabled, slug, city, listed, created_at";

export interface TicketTypeRow {
  id: string;
  event_id: string;
  name: string;
  kind: TicketKind;
  price: number | null;
  quantity: number;
  /** quota vendu en ligne, en plus des billets imprimés */
  online_quantity: number;
  /** créa facultative de la catégorie (sinon affiche de l'événement) */
  poster_path: string | null;
  ticket_bg_path: string | null;
  /** largeur/hauteur de la créa ; numeric → PostgREST peut le renvoyer en chaîne */
  bg_aspect: number | string | null;
  color: string;
  sort: number;
  created_at: string;
}

export const TICKET_TYPE_COLUMNS = "id, event_id, name, kind, price, quantity, online_quantity, color, sort, poster_path, ticket_bg_path, bg_aspect, created_at";

export interface TicketRow {
  id: string;
  event_id: string;
  ticket_type_id: string;
  serial: number;
  code: string;
  status: TicketStatus;
  origin: TicketOrigin;
  buyer_name: string | null;
  buyer_phone: string | null;
  used_at: string | null;
  used_by: string | null;
  created_at: string;
}

export interface ScannerRow {
  id: string;
  event_id: string;
  label: string;
  can_resell: boolean;
  active: boolean;
  last_seen_at: string | null;
  created_at: string;
}

/** Jamais access_code_hmac dans les sélections renvoyées au client. */
export const SCANNER_COLUMNS = "id, event_id, label, can_resell, active, last_seen_at, created_at";

export interface ScanRow {
  id: number;
  event_id: string;
  scanner_id: string | null;
  ticket_id: string | null;
  result: ScanResultCode;
  /** null pour les scans antérieurs à la migration 0003 */
  source: ScanSource | null;
  replayed: boolean;
  created_at: string;
}

export interface SaleRow {
  id: string;
  event_id: string;
  scanner_id: string | null;
  ticket_id: string;
  ticket_type_id: string;
  amount: number;
  payment_method: PaymentMethod;
  payment_ref: string | null;
  buyer_name: string | null;
  buyer_phone: string;
  created_at: string;
}
