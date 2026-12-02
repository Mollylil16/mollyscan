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
  BG_FALLBACK,
  CROP_MARK_MM,
  LANDSCAPE_MIN_RATIO,
  MM_TO_PT,
  PRINT_TICKET_MM,
  TICKET_W,
  ticketGeometry,
  type TicketGeometry,
} from "@/lib/ticket-layout";
import type { TicketKind } from "@/types/contracts";

/**
 * Rendu PDF imprimeur, conforme à src/lib/ticket-layout.ts.
 * Conventions : coordonnées du gabarit en px, largeur 1920 ; hauteur 1080 (standard 16:9) ou variable pour
 * une catégorie qui a sa propre créa (ticketGeometry) ; `y` des textes = lignes de base, `y` des formes = bord haut.
 * Chaque fond (événement, catégories) est intégré une seule fois par document.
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

export interface PdfBackground {
  bytes: Uint8Array | null;
  /** largeur/hauteur de la créa de catégorie ; null = fond d'événement 16:9 standard */
  aspect: number | null;
}

export interface RenderOptions {
  event: PdfEvent;
  tickets: (PdfTicket & { /** clé dans `typeBackgrounds` (id de catégorie) */ bgKey?: string })[];
  /** fond 1920×1080 PNG ou JPEG de l'événement (un ancien fond portrait est posé en contain) ; null → fond uni */
  background: Uint8Array | null;
  /** créas par catégorie : fond composé 1920 × (1440 / aspect) */
  typeBackgrounds?: Record<string, PdfBackground>;
  layout: PdfLayout;
}

/** pt par px du gabarit (largeur fixe 1920 px = 160 mm) */
const S = (PRINT_TICKET_MM.w / TICKET_W) * MM_TO_PT;

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  charset: Set<number>;
}

interface Ctx {
  fonts: Fonts;
  event: { rawName: string; date: string; venue: string };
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

function drawTicket(
  page: PDFPage,
  ctx: Ctx,
  t: PdfTicket,
  originMm: { x: number; y: number },
  g: TicketGeometry,
  bg: PDFImage | null,
) {
  const pageH = page.getHeight();
  const ox = originMm.x * MM_TO_PT;
  const oyTop = pageH - originMm.y * MM_TO_PT; // haut du ticket, en pt depuis le bas
  const X = (px: number) => ox + px * S;
  const Y = (px: number) => oyTop - px * S;
  const { fonts } = ctx;
  const rect = (x: number, y: number, w: number, h: number) => ({ x: X(x), y: Y(y + h), w: w * S, h: h * S });
  const white = (txt: string) => toWinAnsi(txt, fonts.charset);
  const { x: TX, maxW } = g.text;

  // Fond : sur tout le ticket ; ancien fond portrait (événement) posé en contain dans la zone principale
  const full = rect(0, 0, g.w, g.h);
  if (bg && (g.compact || bg.width / bg.height >= LANDSCAPE_MIN_RATIO)) {
    page.drawImage(bg, { x: full.x, y: full.y, width: full.w, height: full.h });
  } else {
    page.drawRectangle({ x: full.x, y: full.y, width: full.w, height: full.h, color: color(BG_FALLBACK) });
    if (bg) {
      const sc = Math.min(g.main.w / bg.width, g.main.h / bg.height);
      const w = bg.width * sc;
      const h = bg.height * sc;
      const r = rect(g.main.x + (g.main.w - w) / 2, g.main.y + (g.main.h - h) / 2, w, h);
      page.drawImage(bg, { x: r.x, y: r.y, width: r.w, height: r.h });
    }
  }

  // Talon assombri (contraste des textes blancs)
  const stub = rect(g.stub.x, g.stub.y, g.stub.w, g.stub.h);
  page.drawRectangle({ x: stub.x, y: stub.y, width: stub.w, height: stub.h, color: color(g.stub.shade), opacity: g.stub.shadeOpacity });

  // Perforation verticale + encoches (blanc papier)
  const pf = g.perforation;
  const nr = pf.notchRadius;
  page.drawSvgPath(`M${pf.x} ${nr + 14}V${g.h - nr - 14}`, {
    x: ox,
    y: oyTop,
    scale: S,
    borderColor: color(pf.color),
    borderOpacity: pf.opacity,
    borderWidth: pf.width,
    borderDashArray: [pf.dash, pf.gap],
  });
  for (const cy of [pf.top, pf.bottom]) page.drawCircle({ x: X(pf.x), y: Y(cy), size: nr * S, color: rgb(1, 1, 1) });

  // Carte blanche + QR vectoriel
  const card = g.qrCard;
  page.drawSvgPath(roundedRectPath(card.x, card.y, card.size, card.size, card.radius), { x: ox, y: oyTop, scale: S, color: color(card.fill) });
  if (t.qrPayload) {
    const qr = QRCode.create(t.qrPayload, { errorCorrectionLevel: g.qr.errorCorrection });
    const n = qr.modules.size;
    const mod = g.qr.size / (n + 2 * g.qr.margin);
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
        const xPx = g.qr.x + (g.qr.margin + start) * mod;
        const yPx = g.qr.y + (g.qr.margin + r) * mod;
        // léger recouvrement vertical : évite les filets blancs entre rangées à l'impression
        ops.push(rectangle(X(xPx), Y(yPx + mod) - 0.02, (c - start) * mod * S, mod * S + 0.04));
      }
    }
    ops.push(fill(), popGraphicsState());
    page.pushOperators(...ops);
  }

  // Code lisible sous le QR (centré sur la carte) ; en compact : « CODE · N° 0042 »
  const cu = g.codeUnderQr;
  const codeText = white(cu.withSerial ? `${t.code} · ${formatSerial(t.serial)}` : t.code);
  const codeW = widthPx(fonts.mono, codeText, cu.size) + cu.letterSpacing * (codeText.length - 1);
  page.pushOperators(pushGraphicsState(), setCharacterSpacing(cu.letterSpacing * S));
  page.drawText(codeText, {
    x: X(card.x + card.size / 2 - codeW / 2),
    y: Y(cu.y),
    size: cu.size * S,
    font: fonts.mono,
    color: color(cu.color),
  });
  page.pushOperators(popGraphicsState());

  const priceText = white(formatPrice(t.kind === "invite" ? null : t.price));

  // Compact : titre « catégorie · prix »
  if (g.headline) {
    const hl = g.headline;
    page.drawText(ellipsize(fonts.bold, `${white(t.typeName) || "Ticket"} · ${priceText}`, hl.size, maxW), {
      x: X(TX),
      y: Y(hl.y),
      size: hl.size * S,
      font: fonts.bold,
      color: color(hl.color),
    });
  }

  // Nom de l'événement
  if (g.eventName) {
    const en = g.eventName;
    wrapText(fonts.bold, ctx.event.rawName, en.size, maxW, en.maxLines).forEach((line, i) => {
      page.drawText(line, { x: X(TX), y: Y(en.y + i * en.lineHeight), size: en.size * S, font: fonts.bold, color: color(en.color) });
    });
  }

  // Date · heure (/ lieu)
  if (g.meta) {
    const m = g.meta;
    [ctx.event.date, ctx.event.venue].slice(0, m.lines).forEach((line, i) => {
      page.drawText(ellipsize(fonts.regular, line, m.size, maxW), {
        x: X(TX),
        y: Y(m.y + i * m.lineHeight),
        size: m.size * S,
        font: fonts.regular,
        color: color(m.color),
        opacity: m.opacity,
      });
    });
  }

  // Badge catégorie
  if (g.badge) {
    const b = g.badge;
    const label = ellipsize(fonts.bold, white(t.typeName) || "Ticket", b.size, maxW - 2 * b.padX);
    const badgeW = widthPx(fonts.bold, label, b.size) + 2 * b.padX;
    page.drawSvgPath(roundedRectPath(TX, b.y, badgeW, b.h, b.radius), { x: ox, y: oyTop, scale: S, color: color(t.color) });
    page.drawText(label, {
      x: X(TX + b.padX),
      y: Y(b.y + b.h / 2 + b.size * 0.35),
      size: b.size * S,
      font: fonts.bold,
      color: color(badgeTextColor(t.color)),
    });
  }

  // Prix ou « INVITÉ » (réduit si trop large)
  if (g.price) {
    let priceSize: number = g.price.size;
    while (priceSize > 24 && widthPx(fonts.bold, priceText, priceSize) > maxW) priceSize -= 2;
    page.drawText(priceText, { x: X(TX), y: Y(g.price.y), size: priceSize * S, font: fonts.bold, color: color(g.price.color) });
  }

  // N° de série
  if (g.serial) {
    page.drawText(white(formatSerial(t.serial)), {
      x: X(TX),
      y: Y(g.serial.y),
      size: g.serial.size * S,
      font: fonts.mono,
      color: color(g.serial.color),
      opacity: g.serial.opacity,
    });
  }

  // Mention discrète
  if (g.footer) {
    page.drawText(white(g.footer.text), {
      x: X(TX),
      y: Y(g.footer.y),
      size: g.footer.size * S,
      font: fonts.regular,
      color: color(g.footer.color),
      opacity: g.footer.opacity,
    });
  }
}

/** Traits de coupe aux 4 coins d'un ticket, à l'extérieur (décalés de 1 mm). */
function drawCropMarks(page: PDFPage, originMm: { x: number; y: number }, heightMm: number) {
  const pageH = page.getHeight();
  const off = 1;
  const len = CROP_MARK_MM;
  const thickness = 0.4;
  const black = rgb(0, 0, 0);
  const left = originMm.x;
  const right = originMm.x + PRINT_TICKET_MM.w;
  const top = originMm.y;
  const bottom = originMm.y + heightMm;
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

/** Marge haute/basse minimale sur A4 (place des traits de coupe). */
const A4_MARGIN_MM = 5;

export async function renderTicketsPdf(opts: RenderOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Tickets — ${opts.event.name}`);
  doc.setProducer("MollyScan");
  doc.setCreator("MollyScan");

  const [regular, bold, mono, eventBg] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.CourierBold),
    embedBackground(doc, opts.background),
  ]);
  const charset = new Set(regular.getCharacterSet());
  const ctx: Ctx = {
    fonts: { regular, bold, mono, charset },
    event: {
      rawName: toWinAnsi(opts.event.name, charset),
      date: toWinAnsi(formatEventDate(opts.event.startsAt), charset),
      venue: toWinAnsi(opts.event.venue, charset),
    },
  };

  // Un fond intégré une seule fois par document, même partagé par des centaines de tickets.
  const embedded = new Map<string, Promise<{ img: PDFImage | null; g: TicketGeometry }>>();
  const standard = { img: eventBg, g: ticketGeometry(null) };
  const resolve = (key?: string) => {
    const tb = key ? opts.typeBackgrounds?.[key] : undefined;
    if (!key || !tb?.bytes) return Promise.resolve(standard);
    let p = embedded.get(key);
    if (!p) {
      p = embedBackground(doc, tb.bytes).then((img) => (img ? { img, g: ticketGeometry(tb.aspect) } : standard));
      embedded.set(key, p);
    }
    return p;
  };
  const items = await Promise.all(opts.tickets.map(async (t) => ({ t, ...(await resolve(t.bgKey)) })));

  if (opts.layout === "single") {
    for (const { t, img, g } of items) {
      const page = doc.addPage([g.printMm.w * MM_TO_PT, g.printMm.h * MM_TO_PT]);
      drawTicket(page, ctx, t, { x: 0, y: 0 }, g, img);
    }
  } else {
    // A4 portrait : tickets empilés (autant que la hauteur le permet), bloc centré, traits de coupe
    const usable = A4_MM.h - 2 * A4_MARGIN_MM;
    const pages: (typeof items)[] = [];
    let current: typeof items = [];
    let used = 0;
    for (const it of items) {
      const need = (current.length ? A4_GAP_MM : 0) + it.g.printMm.h;
      if (current.length && used + need > usable) {
        pages.push(current);
        current = [];
        used = 0;
      }
      used += (current.length ? A4_GAP_MM : 0) + it.g.printMm.h;
      current.push(it);
    }
    if (current.length) pages.push(current);

    const x0 = (A4_MM.w - PRINT_TICKET_MM.w) / 2;
    for (const group of pages) {
      const page = doc.addPage([A4_MM.w * MM_TO_PT, A4_MM.h * MM_TO_PT]);
      const total = group.reduce((n, it) => n + it.g.printMm.h, 0) + (group.length - 1) * A4_GAP_MM;
      let y = (A4_MM.h - total) / 2;
      for (const { t, img, g } of group) {
        const origin = { x: x0, y };
        drawTicket(page, ctx, t, origin, g, img);
        drawCropMarks(page, origin, g.printMm.h);
        y += g.printMm.h + A4_GAP_MM;
      }
    }
  }

  if (!opts.tickets.length) {
    const page = doc.addPage([A4_MM.w * MM_TO_PT, A4_MM.h * MM_TO_PT]);
    page.drawText("Aucun ticket à imprimer.", { x: 56, y: page.getHeight() - 80, size: 14, font: regular });
  }

  return doc.save({ objectsPerTick: 5000 });
}
