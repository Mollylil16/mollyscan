/**
 * Spécification unique de la mise en page d'un ticket 9:16.
 * Utilisée par :
 *  - le rendu navigateur (canvas) : composition du fond + aperçu + ticket numérique /t/[code]
 *  - le rendu PDF imprimeur (pdf-lib, côté serveur)
 * Coordonnées en pixels sur un canevas 1080×1920, origine en haut à gauche.
 * Pour le PDF, convertir avec `toPdf()` (origine pdf-lib en bas à gauche).
 */

export const TICKET_W = 1080;
export const TICKET_H = 1920;

/** Taille physique d'impression d'un ticket (mm). 90 × 160 = 9:16 */
export const PRINT_TICKET_MM = { w: 90, h: 160 } as const;
/** A4 portrait : 2 tickets côte à côte, marges et traits de coupe */
export const A4_MM = { w: 210, h: 297 } as const;
export const A4_TICKETS_PER_PAGE = 2;
export const A4_GAP_MM = 10;
export const CROP_MARK_MM = 4;
export const BLEED_MM = 0;

/** Zone où l'affiche est placée en « contain » lors de la composition du fond */
export const POSTER_REGION = { x: 48, y: 48, w: 984, h: 1200, radius: 32 } as const;

/** Fond flou étendu derrière l'affiche */
export const BG_BLUR_PX = 60;
export const BG_OVERLAY = "rgba(8, 8, 14, 0.55)";

/** Talon (zone d'information), blanc pour garantir le contraste du QR */
export const STUB = { x: 48, y: 1290, w: 984, h: 582, radius: 40, fill: "#FFFFFF" } as const;

/** Ligne de perforation décorative entre affiche et talon */
export const PERFORATION = { y: 1290, dash: 18, gap: 14, notchRadius: 26 } as const;

/** QR à gauche du talon (inclut sa zone de silence blanche) */
export const QR = { x: 88, y: 1330, size: 420, margin: 2, errorCorrection: "Q" as const };

/** Bloc texte à droite du QR */
export const TEXT = {
  x: 548,
  maxW: 444,
  eventName: { y: 1372, size: 46, weight: 800, lineHeight: 52, maxLines: 2, color: "#0B0B12" },
  meta: { y: 1500, size: 28, weight: 500, lineHeight: 36, color: "#4A4A5A" }, // date · heure / lieu
  badge: { y: 1600, h: 56, padX: 22, radius: 28, size: 28, weight: 700 }, // fond = couleur de la catégorie
  price: { y: 1712, size: 54, weight: 800, color: "#0B0B12" }, // "5 000 FCFA" ou "INVITÉ"
  serial: { y: 1800, size: 26, weight: 600, color: "#6B6B7B", mono: true }, // "N° 0042 · K7P9Q2XMAB"
} as const;

/** Code humain lisible sous le QR */
export const CODE_UNDER_QR = { y: 1790, size: 30, weight: 700, color: "#0B0B12", mono: true, letterSpacing: 4 };

/** Logo / mention discrète en bas du talon */
export const FOOTER = { y: 1852, size: 20, color: "#9A9AAA", text: "Sécurisé par MollyScan" } as const;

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

/** Nombre de tickets max par fichier PDF (≈ 2,3 Ko/ticket + fond ≈ 0,5 Mo → < 4,5 Mo, limite de réponse Vercel). */
export const PRINT_PART_SIZE = 800;
