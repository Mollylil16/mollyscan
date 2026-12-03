/**
 * Contrats d'API partagés entre backend (src/app/api, src/server) et frontend.
 * Toute route renvoie du JSON. En cas d'erreur : HTTP 4xx/5xx + ApiError.
 * Montants en FCFA, entiers. Dates en ISO 8601 (UTC).
 */

export type ApiError = { error: { code: string; message: string } };

// ---------- Domaine ----------

export type TicketKind = "paid" | "invite";
export type TicketStatus = "valid" | "used" | "void";
export type TicketOrigin = "batch" | "resale" | "online";
export type EventStatus = "draft" | "published";
export type ScanResultCode = "ok" | "already_used" | "invalid" | "wrong_event" | "void";
export type PaymentMethod = "wave" | "cash";
export type ScanSource = "camera" | "manual";

export interface TicketTypeDTO {
  id: string;
  name: string;
  kind: TicketKind;
  /** null pour les invitations */
  price: number | null;
  /** billets IMPRIMÉS (lot) */
  quantity: number;
  /** quota vendu en ligne, en plus des imprimés (0 = pas de vente en ligne ; toujours 0 pour invite) */
  onlineQuantity?: number;
  /** créa propre à la catégorie (URLs signées) ; null => affiche de l'événement */
  posterUrl?: string | null;
  ticketBgUrl?: string | null;
  /** largeur/hauteur de la créa (gabarit à hauteur variable, voir ticketGeometry) */
  bgAspect?: number | null;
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
  /** Numéro Wave qui reçoit les paiements de la revente (format local affichable, ex. "0705019509").
   *  null => numéro par défaut de la plateforme (DEFAULT_WAVE_NUMBER). */
  waveNumber?: string | null;
  /** Lien de paiement Wave Business (https://pay.wave.com/...), prioritaire sur waveNumber s'il est renseigné */
  wavePayLink?: string | null;
  /** vente en ligne activée ; page publique /e/:slug */
  onlineSalesEnabled?: boolean;
  slug?: string;
  /** visible dans la vitrine publique MollyScan (sinon accessible seulement par lien) */
  listed?: boolean;
  city?: string | null;
  /** commandes en ligne en attente de validation */
  pendingOrders?: number;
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
  /** vente en ligne : billets émis (hors annulés), recette des commandes confirmées, commandes en attente */
  online?: { count: number; revenue: number; pending: number };
}

export interface ScanLogDTO {
  id: string;
  result: ScanResultCode;
  createdAt: string;
  scannerLabel: string;
  /** "manual" = code saisi à la main (pas de signature QR vérifiée) */
  source?: ScanSource;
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
  /** défaut proposé par l'assistant : 20 si la revente est activée */
  resaleLimit?: number | null;
  /** chiffres uniquement, 8..15 ; null/absent => numéro par défaut */
  waveNumber?: string | null;
  /** lien Wave Business facultatif (https://pay.wave.com/...) */
  wavePayLink?: string | null;
  /** UUID généré par l'assistant : rejouer la création avec la même clé renvoie le même brouillon (pas de doublon) */
  clientRef?: string;
  /** ville (filtre de la vitrine), <= 60 */
  city?: string | null;
  /** afficher dans la vitrine publique (défaut true) */
  listed?: boolean;
  ticketTypes: {
    name: string; // 1..40
    kind: TicketKind;
    price: number | null; // entier > 0 si paid, null si invite
    quantity: number; // 1..5000 ; total événement <= 10000 (imprimés)
    onlineQuantity?: number; // 0..5000, paid uniquement
    color?: string;
  }[];
}

// GET /api/events -> { events: (EventDTO & { totalIssued: number; totalScanned: number })[] }
// GET /api/events/:id -> { event: EventDTO }
// PATCH /api/events/:id  (draft uniquement pour ticketTypes) -> { event: EventDTO }
// DELETE /api/events/:id (brouillon uniquement, 409 sinon) -> { ok: true }
export type UpdateEventInput = Partial<CreateEventInput>;

// POST /api/events/:id/poster -> { event: EventDTO }
// Le frontend a déjà uploadé les fichiers dans le bucket "posters" sous `${userId}/${eventId}/...`
export interface AttachPosterInput {
  posterPath: string;
  ticketBgPath: string; // PNG/JPEG 1920x1080 (16:9) composé côté client
}

// POST   /api/events/:id/ticket-types/:typeId/poster -> { event: EventDTO }  (créa de la catégorie ; brouillon ou publié)
// DELETE /api/events/:id/ticket-types/:typeId/poster -> { event: EventDTO }  (retour à l'affiche de l'événement)
export interface AttachTypePosterInput {
  posterPath: string; // créa d'origine, sous `${userId}/${eventId}/`
  ticketBgPath: string; // fond composé PNG/JPEG 1920 × round(1440 / bgAspect), même dossier
  bgAspect: number; // largeur/hauteur de la créa (0,5..10)
}

// POST /api/events/:id/generate -> { event: EventDTO; generated: number }
// Crée les tickets batch. Erreur 409 si déjà générés, 400 si pas d'affiche.

// GET /api/events/:id/stats -> EventStatsDTO
// GET /api/events/:id/scans?result=&cursor= -> { items: ScanLogDTO[]; nextCursor: string | null }
// GET /api/events/:id/sales -> { items: SaleDTO[] }
// GET /api/events/:id/export.csv -> text/csv (tickets + statut)
// GET /api/events/:id/sales.csv  -> text/csv (ventes : date, scanneur, catégorie, montant, mode, réf. Wave normalisée,
//                                   téléphone acheteur, code ticket) — rapprochement avec le relevé Wave Business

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

// Les PDF sont découpés en parties de PRINT_PART_SIZE tickets (limite de 4,5 Mo par réponse sur Vercel).
// GET /api/events/:id/print-info?type=<ticketTypeId> -> PrintInfoDTO
// GET /api/events/:id/tickets.pdf?layout=a4|single&type=<ticketTypeId>&part=<1..N>  -> application/pdf (part défaut 1)
export interface PrintInfoDTO {
  totalTickets: number;
  partSize: number;
  parts: { part: number; fromSerial: number; toSerial: number; count: number }[];
}
// POST /api/events/:id/print-links -> { url: string; expiresAt: string; link: PrintLinkDTO }
export interface CreatePrintLinkInput {
  expiresInHours?: number; // défaut 24, max 72 ; toujours plafonné à l'heure de début de l'événement
}
// GET    /api/events/:id/print-links            -> { items: PrintLinkDTO[] }
// DELETE /api/events/:id/print-links/:linkId    -> { ok: true }   (révocation immédiate)
export interface PrintLinkDTO {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  /** nombre de PDF téléchargés via ce lien (max MAX_PRINT_DOWNLOADS, puis refus 410) */
  downloads: number;
  maxDownloads: number;
  lastDownloadAt: string | null;
}
// GET /api/print/:token -> { event: { name, venue, startsAt }; totalTickets: number; byType: {name,count}[]; parts: PrintInfoDTO["parts"]; downloadsLeft: number }
// GET /api/print/:token/pdf?layout=a4|single&part=<1..N> -> application/pdf (sans compte ; 410 si révoqué/épuisé)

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
    /** numéro Wave effectif (celui de l'événement ou le défaut), à afficher en grand à l'écran de vente */
    waveNumber?: string;
    /** lien Wave Business : l'écran de vente affiche un QR de ce lien avec ?amount= */
    wavePayLink?: string | null;
  };
  progress: { issued: number; scanned: number };
  /** catégories vendables sur place (paid uniquement), vide si pas de droit de revente */
  sellableTypes: { id: string; name: string; price: number; color: string; remaining: number | null }[];
}

// POST /api/scanner/scan -> ScanResponseDTO
export interface ScanInput {
  /** contenu brut du QR (MS1.code.sig) OU code ticket saisi à la main */
  payload: string;
  /** "camera" : seul le format signé MS1 est accepté. "manual" : code nu accepté, journalisé comme saisie manuelle.
   *  Absent => "camera". */
  source?: ScanSource;
  /** UUID généré par le client pour UNE lecture physique, renvoyé à l'identique lors d'un nouvel essai après erreur
   *  réseau/serveur. Le serveur répond "ok" à un nouvel essai seulement si c'est CE même attemptId (et ce même
   *  scanneur) qui a validé le ticket. Le client ne transforme JAMAIS lui-même un résultat en "ok". */
  attemptId?: string;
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
  /** true si "ok" correspond au rejeu d'un essai déjà validé (même attemptId) */
  replayed?: boolean;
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
  paymentRef?: string | null; // requis si wave ; normalisé serveur (majuscules, sans espaces ni séparateurs)
  /** UUID généré par le client à l'ouverture du formulaire : un double envoi renvoie la même vente */
  idempotencyKey?: string;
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
  /** ticketBgUrl = fond résolu (créa de la catégorie sinon événement) */
  event: { name: string; venue: string; startsAt: string; ticketBgUrl: string | null; bgAspect?: number | null };
}

// ---------- Vente en ligne (paiement Wave manuel vérifié par l'organisateur) ----------
// Chaque catégorie payante a un quota « en ligne » séparé des billets imprimés (TicketTypeDTO.onlineQuantity).
// Les billets en ligne sont créés (origin "online") à la CONFIRMATION de la commande par l'organisateur.
// Les commandes en attente réservent le quota ; une commande non confirmée expire après ORDER_TTL_HOURS.

export type OrderStatus = "pending" | "confirmed" | "rejected" | "expired";

export interface OnlineTypeDTO {
  id: string;
  name: string;
  price: number;
  color: string;
  /** places commandables, PLAFONNÉ à 10 : le vrai stock n'est jamais exposé au public ; 0 = complet */
  remaining: number;
  /** fond de la catégorie s'il a sa créa, sinon celui de l'événement */
  ticketBgUrl?: string | null;
  bgAspect?: number | null;
}

// GET /api/public/events/:slug -> PublicEventDTO   (404 si vente en ligne désactivée ou événement passé)
export interface PublicEventDTO {
  slug: string;
  name: string;
  venue: string;
  startsAt: string;
  description: string | null;
  posterUrl: string | null;
  ticketBgUrl: string | null;
  /** numéro Wave à payer (événement sinon DEFAULT_WAVE_NUMBER) */
  waveNumber: string;
  /** si présent : bouton « Payer X FCFA avec Wave » → waveAmountLink(wavePayLink, montant) */
  wavePayLink?: string | null;
  types: OnlineTypeDTO[];
  organizer?: OrganizerCardDTO;
  city?: string | null;
}

// POST /api/public/events/:slug/orders -> { order: PublicOrderDTO }  (201 ; 409 quota épuisé / réf. Wave déjà utilisée ; 429)
export interface CreateOrderInput {
  ticketTypeId: string;
  quantity: number; // 1..10
  buyerName: string; // 2..120
  buyerPhone: string; // WhatsApp, normalisé 225 par défaut
  waveRef: string; // référence de transaction Wave, normalisée serveur (même règle que la revente)
  /** UUID client : rejouer renvoie la même commande */
  idempotencyKey?: string;
}

// GET /api/public/orders/:token -> { order: PublicOrderDTO }  (token secret de 32 octets, seule clé d'accès)
export interface PublicOrderDTO {
  token: string;
  status: OrderStatus;
  createdAt: string;
  /** ticketBgUrl = fond résolu (créa de la catégorie sinon événement) ; bgAspect non null => gabarit à hauteur variable */
  event: { name: string; venue: string; startsAt: string; ticketBgUrl: string | null; bgAspect?: number | null };
  typeName: string;
  quantity: number;
  amount: number;
  buyerName: string;
  /** vide tant que la commande n'est pas confirmée */
  tickets: { code: string; serial: number; qrPayload: string; status: TicketStatus }[];
}

// Organisateur
// GET  /api/events/:id/orders?status=pending|confirmed|rejected|expired -> { items: OrderDTO[] }
// POST /api/events/:id/orders/:orderId/confirm -> { order: OrderDTO; whatsappUrl: string }  (crée les billets ; idempotent)
// POST /api/events/:id/orders/:orderId/reject  -> { order: OrderDTO }
// PATCH /api/events/:id/online  -> { event: EventDTO }   (activer/désactiver, quotas en ligne, modifiable après publication)
export interface OrderDTO {
  id: string;
  status: OrderStatus;
  createdAt: string;
  decidedAt: string | null;
  typeName: string;
  quantity: number;
  amount: number;
  waveRef: string;
  buyerName: string;
  buyerPhone: string;
  /** URL publique de la commande (/commande/:token) à renvoyer à l'acheteur */
  orderUrl: string;
}
export interface UpdateOnlineSalesInput {
  enabled: boolean;
  /** afficher dans la vitrine publique ; absent => inchangé */
  listed?: boolean;
  /** moyen de paiement (absent => inchangé ; null => retirer) */
  waveNumber?: string | null;
  wavePayLink?: string | null;
  /** quotas en ligne par catégorie payante (0..5000) ; ne peut pas descendre sous le nombre déjà vendu/réservé */
  quotas: { ticketTypeId: string; onlineQuantity: number }[];
}

// ---------- Vitrine publique : catalogue des événements + pages des structures ----------
// Un événement apparaît dans la vitrine si : publié, vente en ligne activée, listed = true, pas encore commencé
// (la section « passés » d'une structure montre aussi les événements terminés listés).

export interface OrganizerLinks {
  facebook?: string | null;
  instagram?: string | null;
  tiktok?: string | null;
  whatsapp?: string | null; // numéro, chiffres uniquement
  website?: string | null;
}

export interface OrganizerCardDTO {
  slug: string;
  name: string; // org_name sinon full_name
  logoUrl: string | null;
}

export interface PublicEventCardDTO {
  slug: string;
  name: string;
  venue: string;
  city: string | null;
  startsAt: string;
  posterUrl: string | null;
  /** plus petit prix en ligne disponible, null si aucun */
  fromPrice: number | null;
  soldOut: boolean;
  organizer: OrganizerCardDTO;
}

// GET /api/public/catalog?q=&city=&when=all|weekend|month&cursor= -> { items: PublicEventCardDTO[]; nextCursor: string | null; cities: string[] }
// GET /api/public/organizers/:slug -> { organizer: OrganizerPublicDTO; upcoming: PublicEventCardDTO[]; past: PublicEventCardDTO[] }
export interface OrganizerPublicDTO extends OrganizerCardDTO {
  bio: string | null;
  city: string | null;
  links: OrganizerLinks;
}

// Profil public de l'organisateur connecté
// GET   /api/me/profile -> { profile: OrganizerProfileDTO }
// PATCH /api/me/profile -> { profile: OrganizerProfileDTO }
// Logo : upload Storage `${uid}/profile/logo-<horodatage>.(png|jpg)` (carré, ≤ 512 px, JPEG/PNG) puis PATCH { logoPath }.
export interface OrganizerProfileDTO extends OrganizerPublicDTO {
  /** URL publique complète de la page structure (/o/:slug) */
  publicUrl: string;
}
export interface UpdateProfileInput {
  publicName?: string | null; // 2..80 ; null => org_name/full_name
  bio?: string | null; // <= 500
  city?: string | null; // <= 60
  links?: OrganizerLinks;
  logoPath?: string | null; // null => retirer le logo
  /** slug personnalisé 3..40 [a-z0-9-], unique */
  slug?: string;
}
