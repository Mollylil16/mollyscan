import "server-only";

import {
  fill,
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setCharacterSpacing,
  setFillingRgbColor,
  StandardFonts,
} from "pdf-lib";
import QRCode from "qrcode";
import { formatEventDate, formatPrice, formatSerial } from "@/lib/format";
import {
  A4_GAP_MM,
  A4_MM,
  A4_TICKETS_PER_PAGE,
  BG_FALLBACK,
  CODE_UNDER_QR,
  CROP_MARK_MM,
  FOOTER,
  LANDSCAPE_MIN_RATIO,
  MAIN,
  MM_TO_PT,
  PERFORATION,
  PRINT_TICKET_MM,
  QR,
  QR_CARD,
  STUB,
  TEXT,
  TICKET_H,
  TICKET_W,
  toPdf,
} from "@/lib/ticket-layout";
import type { TicketKind } from "@/types/contracts";

/**
 * Rendu PDF imprimeur, conforme à src/lib/ticket-layout.ts.
 * Conventions : coordonnées du gabarit en px sur 1920×1080 (paysage 16:9) ; les `y` des textes sont des
 * lignes de base (alphabetic), les `y` des formes sont leur bord haut.
 * Polices : Helvetica / Courier standard (encodage WinAnsi : accents français, « N° », « · »
 * pris en charge, aucun fichier de police à embarquer). Le fond est intégré une seule fois.
 */

export type PdfLayout = "a4" | "single";

export interface PdfTicket {
  code: string;
  serial: number;
  typeName: string;
  kind: TicketKind;
  price: number | null;
  color: string;
  /** charge utile signée `MS1.{code}.{sig}` (calculée par l'appelant) */
  qrPayload: string;
}

export interface PdfEvent {
  name: string;
  venue: string;
  startsAt: string;
}

export interface RenderOptions {
  event: PdfEvent;
  tickets: PdfTicket[];
  /** fond 1920×1080 PNG ou JPEG (un ancien fond portrait est posé en contain) ; null → fond uni sombre */
  background: Uint8Array | null;
  layout: PdfLayout;
}

/** pt par px du gabarit */
const S = (PRINT_TICKET_MM.w / TICKET_W) * MM_TO_PT;
const TICKET_W_PT = PRINT_TICKET_MM.w * MM_TO_PT;
const TICKET_H_PT = PRINT_TICKET_MM.h * MM_TO_PT;

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  charset: Set<number>;
}

interface Ctx {
  fonts: Fonts;
  background: PDFImage | null;
  event: { name: string[]; date: string; venue: string };
}

// ---------- utilitaires ----------

function hexToRgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x7c5cff;
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

function color(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  return rgb(r, g, b);
}

/** Texte lisible sur la couleur de catégorie. */
function badgeTextColor(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.4 ? "#0B0B12" : "#FFFFFF";
}

/** Ramène un texte libre au jeu WinAnsi des polices standard (sinon pdf-lib lève une erreur). */
export function toWinAnsi(text: string, charset: Set<number>): string {
  let out = "";
  for (const ch of text.normalize("NFC").replace(/[  -​  　\t\r\n]/g, " ")) {
    const cp = ch.codePointAt(0)!;
    if (charset.has(cp)) {
      out += ch;
      continue;
    }
    const stripped = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (stripped && [...stripped].every((c) => charset.has(c.codePointAt(0)!))) out += stripped;
    else if (cp > 0xffff || /\p{Extended_Pictographic}/u.test(ch)) continue; // emoji : ignoré
    else out += "?";
  }
  return out.replace(/ {2,}/g, " ").trim();
}

function widthPx(font: PDFFont, text: string, sizePx: number) {
  return font.widthOfTextAtSize(text, sizePx);
}

function ellipsize(font: PDFFont, text: string, sizePx: number, maxW: number): string {
  if (widthPx(font, text, sizePx) <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (widthPx(font, `${text.slice(0, mid).trimEnd()}…`, sizePx) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

/** Retour à la ligne glouton, `maxLines` au plus, dernière ligne tronquée avec « … ». */
export function wrapText(font: PDFFont, text: string, sizePx: number, maxW: number, maxLines: number): string[] {
  const words = text.split(" ").filter(Boolean);
  const lines: string[] = [];
  let i = 0;
  while (i < words.length && lines.length < maxLines) {
    let line = words[i++];
    if (widthPx(font, line, sizePx) > maxW) {
      lines.push(ellipsize(font, line, sizePx, maxW));
      continue;
    }
    while (i < words.length && widthPx(font, `${line} ${words[i]}`, sizePx) <= maxW) line += ` ${words[i++]}`;
    lines.push(line);
  }
  if (i < words.length && lines.length) {
    const last = lines.length - 1;
    lines[last] = ellipsize(font, `${lines[last]} ${words.slice(i).join(" ")}`, sizePx, maxW);
  }
  return lines;
}

/** Rectangle arrondi en chemin SVG (coordonnées px du gabarit). */
function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h / 2);
  return (
    `M${x + rr} ${y}H${x + w - rr}A${rr} ${rr} 0 0 1 ${x + w} ${y + rr}` +
    `V${y + h - rr}A${rr} ${rr} 0 0 1 ${x + w - rr} ${y + h}` +
    `H${x + rr}A${rr} ${rr} 0 0 1 ${x} ${y + h - rr}` +
    `V${y + rr}A${rr} ${rr} 0 0 1 ${x + rr} ${y}Z`
  );
}

// ---------- dessin d'un ticket ----------

function drawTicket(page: PDFPage, ctx: Ctx, t: PdfTicket, originMm: { x: number; y: number }) {
  const pageH = page.getHeight();
  const ox = originMm.x * MM_TO_PT;
  const oyTop = pageH - originMm.y * MM_TO_PT; // haut du ticket, en pt depuis le bas
  const X = (px: number) => ox + px * S;
  const Y = (px: number) => oyTop - px * S;
  const { fonts } = ctx;
  const rect = (x: number, y: number, w: number, h: number) => toPdf(pageH, originMm, { x, y, w, h });

  // Fond : 16:9 sur tout le ticket ; ancien fond portrait posé en contain dans la zone principale
  const full = rect(0, 0, TICKET_W, TICKET_H);
  const bg = ctx.background;
  if (bg && bg.width / bg.height >= LANDSCAPE_MIN_RATIO) {
    page.drawImage(bg, { x: full.x, y: full.y, width: full.w, height: full.h });
  } else {
    page.drawRectangle({ x: full.x, y: full.y, width: full.w, height: full.h, color: color(BG_FALLBACK) });
    if (bg) {
      const sc = Math.min(MAIN.w / bg.width, MAIN.h / bg.height);
      const w = bg.width * sc;
      const h = bg.height * sc;
      const r = rect(MAIN.x + (MAIN.w - w) / 2, MAIN.y + (MAIN.h - h) / 2, w, h);
      page.drawImage(bg, { x: r.x, y: r.y, width: r.w, height: r.h });
    }
  }

  // Talon assombri (contraste des textes blancs)
  const stub = rect(STUB.x, STUB.y, STUB.w, STUB.h);
  page.drawRectangle({ x: stub.x, y: stub.y, width: stub.w, height: stub.h, color: color(STUB.shade), opacity: STUB.shadeOpacity });

  // Perforation verticale + encoches (blanc papier : elles se découpent visuellement)
  const nr = PERFORATION.notchRadius;
  page.drawSvgPath(`M${PERFORATION.x} ${nr + 14}V${TICKET_H - nr - 14}`, {
    x: ox,
    y: oyTop,
    scale: S,
    borderColor: color(PERFORATION.color),
    borderOpacity: PERFORATION.opacity,
    borderWidth: PERFORATION.width,
    borderDashArray: [PERFORATION.dash, PERFORATION.gap],
  });
  for (const cy of [0, TICKET_H]) {
    page.drawCircle({ x: X(PERFORATION.x), y: Y(cy), size: nr * S, color: rgb(1, 1, 1) });
  }

  // Carte blanche + QR vectoriel
  page.drawSvgPath(roundedRectPath(QR_CARD.x, QR_CARD.y, QR_CARD.size, QR_CARD.size, QR_CARD.radius), {
    x: ox,
    y: oyTop,
    scale: S,
    color: color(QR_CARD.fill),
  });
  if (t.qrPayload) {
    const qr = QRCode.create(t.qrPayload, { errorCorrectionLevel: QR.errorCorrection });
    const n = qr.modules.size;
    const mod = QR.size / (n + 2 * QR.margin);
    const ops = [pushGraphicsState(), setFillingRgbColor(11 / 255, 11 / 255, 18 / 255)];
    const data = qr.modules.data;
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!data[r * n + c]) {
          c++;
          continue;
        }
        const start = c;
        while (c < n && data[r * n + c]) c++;
        const xPx = QR.x + (QR.margin + start) * mod;
        const yPx = QR.y + (QR.margin + r) * mod;
        // léger recouvrement vertical : évite les filets blancs entre rangées à l'impression
        ops.push(rectangle(X(xPx), Y(yPx + mod) - 0.02, (c - start) * mod * S, mod * S + 0.04));
      }
    }
    ops.push(fill(), popGraphicsState());
    page.pushOperators(...ops);
  }

  // Code lisible sous le QR (centré sur la carte, espacement des lettres)
  const codeText = toWinAnsi(t.code, fonts.charset);
  const codeW = widthPx(fonts.mono, codeText, CODE_UNDER_QR.size) + CODE_UNDER_QR.letterSpacing * (codeText.length - 1);
  page.pushOperators(pushGraphicsState(), setCharacterSpacing(CODE_UNDER_QR.letterSpacing * S));
  page.drawText(codeText, {
    x: X(QR_CARD.x + QR_CARD.size / 2 - codeW / 2),
    y: Y(CODE_UNDER_QR.y),
    size: CODE_UNDER_QR.size * S,
    font: fonts.mono,
    color: color(CODE_UNDER_QR.color),
  });
  page.pushOperators(popGraphicsState());

  // Nom de l'événement (2 lignes max)
  ctx.event.name.forEach((line, i) => {
    page.drawText(line, {
      x: X(TEXT.x),
      y: Y(TEXT.eventName.y + i * TEXT.eventName.lineHeight),
      size: TEXT.eventName.size * S,
      font: fonts.bold,
      color: color(TEXT.eventName.color),
    });
  });

  // Date · heure / lieu
  [ctx.event.date, ctx.event.venue].forEach((line, i) => {
    page.drawText(line, {
      x: X(TEXT.x),
      y: Y(TEXT.meta.y + i * TEXT.meta.lineHeight),
      size: TEXT.meta.size * S,
      font: fonts.regular,
      color: color(TEXT.meta.color),
      opacity: TEXT.meta.opacity,
    });
  });

  // Badge catégorie
  const b = TEXT.badge;
  const label = ellipsize(fonts.bold, toWinAnsi(t.typeName, fonts.charset) || "Ticket", b.size, TEXT.maxW - 2 * b.padX);
  const badgeW = widthPx(fonts.bold, label, b.size) + 2 * b.padX;
  page.drawSvgPath(roundedRectPath(TEXT.x, b.y, badgeW, b.h, b.radius), { x: ox, y: oyTop, scale: S, color: color(t.color) });
  page.drawText(label, {
    x: X(TEXT.x + b.padX),
    y: Y(b.y + b.h / 2 + b.size * 0.35),
    size: b.size * S,
    font: fonts.bold,
    color: color(badgeTextColor(t.color)),
  });

  // Prix ou « INVITÉ » (réduit si trop large)
  const priceText = toWinAnsi(formatPrice(t.kind === "invite" ? null : t.price), fonts.charset);
  let priceSize: number = TEXT.price.size;
  while (priceSize > 24 && widthPx(fonts.bold, priceText, priceSize) > TEXT.maxW) priceSize -= 2;
  page.drawText(priceText, {
    x: X(TEXT.x),
    y: Y(TEXT.price.y),
    size: priceSize * S,
    font: fonts.bold,
    color: color(TEXT.price.color),
  });

  // N° de série
  page.drawText(toWinAnsi(formatSerial(t.serial), fonts.charset), {
    x: X(TEXT.x),
    y: Y(TEXT.serial.y),
    size: TEXT.serial.size * S,
    font: fonts.mono,
    color: color(TEXT.serial.color),
    opacity: TEXT.serial.opacity,
  });

  // Mention discrète
  page.drawText(toWinAnsi(FOOTER.text, fonts.charset), {
    x: X(TEXT.x),
    y: Y(FOOTER.y),
    size: FOOTER.size * S,
    font: fonts.regular,
    color: color(FOOTER.color),
    opacity: FOOTER.opacity,
  });
}

/** Traits de coupe aux 4 coins d'un ticket, à l'extérieur (décalés de 1 mm). */
function drawCropMarks(page: PDFPage, originMm: { x: number; y: number }) {
  const pageH = page.getHeight();
  const off = 1;
  const len = CROP_MARK_MM;
  const thickness = 0.4;
  const black = rgb(0, 0, 0);
  const left = originMm.x;
  const right = originMm.x + PRINT_TICKET_MM.w;
  const top = originMm.y;
  const bottom = originMm.y + PRINT_TICKET_MM.h;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({
      start: { x: x1 * MM_TO_PT, y: pageH - y1 * MM_TO_PT },
      end: { x: x2 * MM_TO_PT, y: pageH - y2 * MM_TO_PT },
      thickness,
      color: black,
    });
  for (const [cx, dx] of [
    [left, -1],
    [right, 1],
  ] as const) {
    for (const [cy, dy] of [
      [top, -1],
      [bottom, 1],
    ] as const) {
      line(cx + dx * off, cy, cx + dx * (off + len), cy); // horizontal
      line(cx, cy + dy * off, cx, cy + dy * (off + len)); // vertical
    }
  }
}

async function embedBackground(doc: PDFDocument, bytes: Uint8Array | null): Promise<PDFImage | null> {
  if (!bytes || bytes.length < 4) return null;
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return await doc.embedPng(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return await doc.embedJpg(bytes);
  } catch (err) {
    console.error("[pdf] fond illisible :", (err as Error).message);
  }
  return null;
}

export async function renderTicketsPdf(opts: RenderOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Tickets — ${opts.event.name}`);
  doc.setProducer("MollyScan");
  doc.setCreator("MollyScan");

  const [regular, bold, mono, background] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.CourierBold),
    embedBackground(doc, opts.background),
  ]);
  const charset = new Set(regular.getCharacterSet());
  const fonts: Fonts = { regular, bold, mono, charset };

  const name = toWinAnsi(opts.event.name, charset);
  const ctx: Ctx = {
    fonts,
    background,
    event: {
      name: wrapText(bold, name, TEXT.eventName.size, TEXT.maxW, TEXT.eventName.maxLines),
      date: ellipsize(regular, toWinAnsi(formatEventDate(opts.event.startsAt), charset), TEXT.meta.size, TEXT.maxW),
      venue: ellipsize(regular, toWinAnsi(opts.event.venue, charset), TEXT.meta.size, TEXT.maxW),
    },
  };

  if (opts.layout === "single") {
    for (const t of opts.tickets) {
      const page = doc.addPage([TICKET_W_PT, TICKET_H_PT]);
      drawTicket(page, ctx, t, { x: 0, y: 0 });
    }
  } else {
    // A4 portrait : 3 tickets paysage empilés, centrés, traits de coupe
    const perPage = A4_TICKETS_PER_PAGE;
    const totalH = perPage * PRINT_TICKET_MM.h + (perPage - 1) * A4_GAP_MM;
    const x0 = (A4_MM.w - PRINT_TICKET_MM.w) / 2;
    const y0 = (A4_MM.h - totalH) / 2;
    for (let i = 0; i < opts.tickets.length; i += perPage) {
      const page = doc.addPage([A4_MM.w * MM_TO_PT, A4_MM.h * MM_TO_PT]);
      opts.tickets.slice(i, i + perPage).forEach((t, j) => {
        const origin = { x: x0, y: y0 + j * (PRINT_TICKET_MM.h + A4_GAP_MM) };
        drawTicket(page, ctx, t, origin);
        drawCropMarks(page, origin);
      });
    }
  }

  if (!opts.tickets.length) {
    const page = doc.addPage([A4_MM.w * MM_TO_PT, A4_MM.h * MM_TO_PT]);
    page.drawText("Aucun ticket à imprimer.", { x: 56, y: page.getHeight() - 80, size: 14, font: regular });
  }

  return doc.save({ objectsPerTick: 5000 });
}
