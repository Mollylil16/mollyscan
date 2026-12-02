/**
 * Spécification unique de la mise en page d'un ticket PAYSAGE 16:9, façon ticket de concert :
 * l'affiche occupe tout le ticket, un talon détachable à droite porte le QR.
 * Utilisée par :
 *  - le rendu navigateur (canvas) : composition du fond + aperçu + ticket numérique /t/[code]
 *  - le rendu PDF imprimeur (pdf-lib, côté serveur)
 * Coordonnées en pixels sur un canevas 1920×1080, origine en haut à gauche.
 * Conventions : les `y` des textes sont des lignes de base (alphabetic), les `y` des formes leur bord haut.
 * Pour le PDF, convertir avec `toPdf()` (origine pdf-lib en bas à gauche).
 */

export const TICKET_W = 1920;
export const TICKET_H = 1080;
/** Un fond plus « étroit » que ce ratio est un ancien fond portrait (1080×1920) : il est dessiné en contain. */
export const LANDSCAPE_MIN_RATIO = 1.6;

/** Taille physique d'impression d'un ticket (mm). 160 × 90 = 16:9 */
export const PRINT_TICKET_MM = { w: 160, h: 90 } as const;
/** A4 portrait : 3 tickets empilés verticalement, centrés, traits de coupe */
export const A4_MM = { w: 210, h: 297 } as const;
export const A4_TICKETS_PER_PAGE = 3;
export const A4_GAP_MM = 8;
export const CROP_MARK_MM = 4;
export const BLEED_MM = 0;

/** Zone principale (affiche), à gauche de la perforation */
export const MAIN = { x: 0, y: 0, w: 1440, h: 1080 } as const;

/** Zone où l'affiche ENTIÈRE est placée en « contain » lors de la composition du fond */
export const POSTER_REGION = { x: 40, y: 40, w: 1360, h: 1000, radius: 28 } as const;

/** Fond flou étendu (sur TOUT le ticket, continuité sous le talon) */
export const BG_BLUR_PX = 60;
export const BG_OVERLAY = "rgba(8, 8, 14, 0.55)";
/** Fond uni des anciens fonds portrait / absence de fond */
export const BG_FALLBACK = "#14141E";

/** Talon détachable à droite : voile supplémentaire pour le contraste des textes blancs */
export const STUB = { x: 1440, y: 0, w: 480, h: 1080, shade: "#08080E", shadeOpacity: 0.5 } as const;

/** Perforation verticale + deux encoches demi-cercle (haut et bas) découpées dans le ticket */
export const PERFORATION = { x: 1440, dash: 16, gap: 14, notchRadius: 30, color: "#FFFFFF", opacity: 0.55, width: 4 } as const;

/** Carte blanche du QR (la marge blanche fait la zone de silence, lisible de nuit) */
export const QR_CARD = { x: 1510, y: 300, size: 340, radius: 24, fill: "#FFFFFF" } as const;
/** QR dans la carte (zone de silence de `margin` modules incluse dans `size`) */
export const QR = { x: 1510, y: 300, size: 340, margin: 3, errorCorrection: "Q" as const };

/** Textes du talon (blancs sur fond assombri) */
export const TEXT = {
  x: 1480,
  maxW: 400,
  eventName: { y: 98, size: 40, weight: 800, lineHeight: 48, maxLines: 2, color: "#FFFFFF", opacity: 1 },
  meta: { y: 206, size: 24, weight: 500, lineHeight: 34, color: "#FFFFFF", opacity: 0.85 }, // date · heure / lieu
  badge: { y: 760, h: 52, padX: 20, radius: 26, size: 26, weight: 700 }, // fond = couleur de la catégorie
  price: { y: 884, size: 50, weight: 800, color: "#FFFFFF", opacity: 1 }, // "5 000 FCFA" ou "INVITÉ"
  serial: { y: 934, size: 24, weight: 600, color: "#FFFFFF", opacity: 0.8, mono: true }, // "N° 0042"
} as const;

/** Code humain lisible sous le QR (centré sur la carte) */
export const CODE_UNDER_QR = { y: 696, size: 30, weight: 700, color: "#FFFFFF", mono: true, letterSpacing: 5 };

/** Mention discrète en bas du talon */
export const FOOTER = { y: 1036, size: 18, color: "#FFFFFF", opacity: 0.6, text: "Sécurisé par MollyScan" } as const;

/** Couleurs proposées par défaut pour les catégories */
export const DEFAULT_TYPE_COLORS = ["#7C5CFF", "#FF5C8A", "#FFB547", "#22C7A9", "#3BA3FF", "#F2F2F7"];
export const INVITE_COLOR = "#D4AF37"; // or

/** Conversion px canevas → points PDF pour un ticket placé en (originXmm, originYmm) depuis le haut-gauche de la page */
export const MM_TO_PT = 72 / 25.4;
export function pxToMm(px: number): number {
  return (px / TICKET_W) * PRINT_TICKET_MM.w;
}
export function toPdf(
  pageHeightPt: number,
  ticketOriginMm: { x: number; y: number },
  rect: { x: number; y: number; w?: number; h?: number },
) {
  const x = (ticketOriginMm.x + pxToMm(rect.x)) * MM_TO_PT;
  const w = rect.w !== undefined ? pxToMm(rect.w) * MM_TO_PT : 0;
  const h = rect.h !== undefined ? pxToMm(rect.h) * MM_TO_PT : 0;
  const yTop = (ticketOriginMm.y + pxToMm(rect.y)) * MM_TO_PT;
  return { x, y: pageHeightPt - yTop - h, w, h };
}

/** Taille de police px canevas → points PDF */
export function fontPxToPt(px: number): number {
  return pxToMm(px) * MM_TO_PT;
}

/** Nombre de tickets max par fichier PDF (≈ 2,5 Ko/ticket + fond ≈ 0,5 Mo → < 4 Mo, limite de réponse Vercel 4,5 Mo). */
export const PRINT_PART_SIZE = 800;

// ---------- Gabarit à hauteur variable (créa par catégorie) ----------

/** Zone créa d'un ticket de catégorie : 1440 px de large ; hauteur = 1440 / ratio, bornée. */
export const CREA_W = 1440;
export const CREA_MIN_H = 480;
export const CREA_MAX_H = 1080;

/**
 * Toutes les cotes d'un ticket, utilisées par le canvas ET le PDF.
 *  - `bgAspect` null : ticket standard 1920×1080 (constantes ci-dessus, inchangées) ;
 *  - `bgAspect` = largeur/hauteur de la créa de la catégorie : largeur 1920 px (160 mm), créa sur
 *    1440 px, hauteur = round(1440 / bgAspect) bornée à [480, 1080] ; talon compact si h < 1080
 *    (titre « catégorie · prix », QR, « code · N° », puis nom/date et mention si la place le permet).
 * QR : min(340, h − 140) px, soit 340 px = 28,3 mm imprimés pour toute hauteur ≥ 480 (≥ 25 mm requis).
 * `y` des textes = ligne de base ; null = élément non dessiné.
 */
export function ticketGeometry(bgAspect: number | null) {
  const h =
    bgAspect && Number.isFinite(bgAspect) && bgAspect > 0
      ? Math.min(CREA_MAX_H, Math.max(CREA_MIN_H, Math.round(CREA_W / bgAspect)))
      : TICKET_H;
  const compact = h < TICKET_H;
  const printMm = { w: PRINT_TICKET_MM.w, h: (h / TICKET_W) * PRINT_TICKET_MM.w };
  const base = {
    w: TICKET_W,
    h,
    compact,
    printMm,
    main: { x: 0, y: 0, w: CREA_W, h },
    stub: { ...STUB, h },
    perforation: { ...PERFORATION, top: 0, bottom: h },
  };
  if (!compact) {
    return {
      ...base,
      qrCard: { ...QR_CARD },
      qr: { ...QR },
      headline: null,
      codeUnderQr: { ...CODE_UNDER_QR, withSerial: false },
      eventName: { ...TEXT.eventName },
      meta: { ...TEXT.meta, lines: 2 },
      badge: { ...TEXT.badge },
      price: { ...TEXT.price },
      serial: { ...TEXT.serial },
      footer: { ...FOOTER },
      text: { x: TEXT.x, maxW: TEXT.maxW },
    };
  }
  const size = Math.min(QR.size, h - 140);
  const qrY = 64;
  const codeY = qrY + size + 36;
  const room = h - codeY;
  const hasMeta = room >= 110;
  const nameY = codeY + 48;
  const lastY = hasMeta ? nameY + 34 : codeY;
  const hasFooter = h - lastY >= 44;
  return {
    ...base,
    qrCard: { ...QR_CARD, y: qrY, size },
    qr: { ...QR, y: qrY, size },
    headline: { y: 44, size: 26, weight: 700, color: "#FFFFFF" }, // « PASS 5 000 F · 5 000 FCFA »
    codeUnderQr: { ...CODE_UNDER_QR, y: codeY, size: 24, letterSpacing: 2, withSerial: true }, // « CODE · N° 0042 »
    eventName: hasMeta ? { ...TEXT.eventName, y: nameY, size: 26, lineHeight: 30, maxLines: 1 } : null,
    meta: hasMeta ? { ...TEXT.meta, y: nameY + 34, size: 22, lines: 1 } : null, // date · heure
    badge: null,
    price: null,
    serial: null,
    footer: hasFooter ? { ...FOOTER, y: h - 18, size: 16 } : null,
    text: { x: TEXT.x, maxW: TEXT.maxW },
  };
}

export type TicketGeometry = ReturnType<typeof ticketGeometry>;

