"use client";

/**
 * Rendu navigateur des tickets 16:9 (paysage), fidèle à src/lib/ticket-layout.ts.
 *  - composeTicketBackground : affiche quelconque → fond 1920×1080 (JPEG)
 *  - renderTicket            : fond + talon + perforation + QR + textes
 */

import QRCode from "qrcode";
import {
  BG_BLUR_PX,
  BG_FALLBACK,
  BG_OVERLAY,
  CODE_UNDER_QR,
  FOOTER,
  LANDSCAPE_MIN_RATIO,
  MAIN,
  PERFORATION,
  POSTER_REGION,
  QR,
  QR_CARD,
  STUB,
  TEXT,
  TICKET_H,
  TICKET_W,
} from "@/lib/ticket-layout";
import { formatEventDate, formatPrice, formatSerial } from "@/lib/format";
import type { TicketKind, TicketStatus } from "@/types/contracts";

type Drawable = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

/** Taille max (px, plus grand côté) avant de dessiner une photo de téléphone. */
const MAX_SOURCE_PX = 2048;

// ---------------------------------------------------------------- chargement

function sizeOf(img: Drawable) {
  if (img instanceof HTMLImageElement) return { w: img.naturalWidth, h: img.naturalHeight };
  return { w: img.width, h: img.height };
}

function loadViaImgElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Impossible de lire cette image. Essayez un fichier JPEG ou PNG."));
    };
    img.src = url;
  });
}

/** Libère la mémoire d'une image décodée ou d'un canevas (Android milieu de gamme : quelques Mo comptent). */
export function releaseDrawable(d: Drawable | null | undefined) {
  if (!d) return;
  if (typeof ImageBitmap !== "undefined" && d instanceof ImageBitmap) d.close();
  else if (d instanceof HTMLCanvasElement) {
    d.width = 0;
    d.height = 0;
  } else if (d instanceof HTMLImageElement) d.src = "";
}

function freeCanvas(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}

/** Dimensions d'une image sans la décoder en entier (en-tête lu par <img>, orientation EXIF appliquée). */
function probeSize(blob: Blob): Promise<{ w: number; h: number; img: HTMLImageElement }> {
  return loadViaImgElement(blob).then((img) => ({ w: img.naturalWidth, h: img.naturalHeight, img }));
}

/**
 * Décode une image UNE fois, directement à taille réduite (plus grand côté ≤ maxPx) :
 * createImageBitmap avec resizeWidth/resizeHeight quand c'est possible (aucune copie pleine
 * résolution en mémoire), sinon repli <img> dessiné réduit sur un canevas. Orientation EXIF appliquée.
 */
export async function decodeImage(blob: Blob, maxPx = MAX_SOURCE_PX): Promise<Drawable> {
  let probe: { w: number; h: number; img: HTMLImageElement };
  try {
    probe = await probeSize(blob);
  } catch {
    throw new Error("Impossible de lire cette image. Essayez un fichier JPEG ou PNG.");
  }
  const { w, h, img } = probe;
  if (!w || !h) throw new Error("Image vide ou illisible.");
  const scale = Math.min(1, maxPx / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(
        blob,
        scale < 1
          ? { imageOrientation: "from-image", resizeWidth: tw, resizeHeight: th, resizeQuality: "high" }
          : { imageOrientation: "from-image" },
      );
      img.src = "";
      return bmp;
    } catch {
      /* repli ci-dessous */
    }
  }
  if (scale >= 1) return img;
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const cx = c.getContext("2d");
  if (!cx) throw new Error("Mémoire insuffisante pour traiter cette image. Fermez d'autres applications et réessayez.");
  cx.imageSmoothingQuality = "high";
  cx.drawImage(img, 0, 0, tw, th);
  img.src = "";
  return c;
}

/** Charge une image distante (URL signée Supabase) sans « salir » le canevas (CORS). */
export async function loadRemoteImage(url: string): Promise<Drawable> {
  const res = await fetch(url, { mode: "cors", cache: "force-cache" });
  if (!res.ok) throw new Error("Image du ticket indisponible.");
  return decodeImage(await res.blob(), 2200);
}

export async function imageAspect(blob: Blob): Promise<number> {
  const { w, h, img } = await probeSize(blob);
  img.src = "";
  return w / h;
}

// ---------------------------------------------------------------- géométrie

function roundRectPath(ctx: CanvasRenderingContext2D | Path2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function coverRect(sw: number, sh: number, dw: number, dh: number, overscan = 1) {
  const s = Math.max(dw / sw, dh / sh) * overscan;
  const w = sw * s;
  const h = sh * s;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h };
}

function containRect(sw: number, sh: number, box: { x: number; y: number; w: number; h: number }) {
  const s = Math.min(box.w / sw, box.h / sh);
  const w = sw * s;
  const h = sh * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

let filterSupport: boolean | null = null;
function supportsCtxFilter(): boolean {
  if (filterSupport !== null) return filterSupport;
  try {
    const c = document.createElement("canvas").getContext("2d");
    if (!c || !("filter" in c)) return (filterSupport = false);
    c.filter = "blur(2px)";
    filterSupport = c.filter === "blur(2px)";
  } catch {
    filterSupport = false;
  }
  return filterSupport;
}

/**
 * Fond flou « cover ». On travaille sur un petit canevas (1/8) : 60 px de flou à pleine
 * résolution deviennent 7,5 px, bien plus rapide sur un Android milieu de gamme. Sans
 * ctx.filter (Safari), on simule le flou par réduction forte puis agrandissement lissé.
 */
function drawBlurredCover(ctx: CanvasRenderingContext2D, img: Drawable) {
  const { w: sw, h: sh } = sizeOf(img);
  const factor = 8;
  const small = document.createElement("canvas");
  small.width = Math.round(TICKET_W / factor);
  small.height = Math.round(TICKET_H / factor);
  const sc = small.getContext("2d")!;
  sc.imageSmoothingQuality = "high";
  // léger débord pour que le flou ne laisse pas de bords transparents
  const r = coverRect(sw, sh, small.width, small.height, 1.18);

  if (supportsCtxFilter()) {
    sc.filter = `blur(${BG_BLUR_PX / factor}px) saturate(1.15)`;
    sc.drawImage(img, r.x, r.y, r.w, r.h);
    sc.filter = "none";
  } else {
    // réduction en cascade : 1/8 → 1/32 → retour à 1/8 (flou doux sans filter)
    const tiny = document.createElement("canvas");
    tiny.width = Math.max(4, Math.round(small.width / 4));
    tiny.height = Math.max(4, Math.round(small.height / 4));
    const tc = tiny.getContext("2d")!;
    tc.imageSmoothingQuality = "high";
    const rt = coverRect(sw, sh, tiny.width, tiny.height, 1.18);
    tc.drawImage(img, rt.x, rt.y, rt.w, rt.h);
    sc.drawImage(tiny, 0, 0, small.width, small.height);
    freeCanvas(tiny);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, TICKET_W, TICKET_H);
  ctx.restore();
  freeCanvas(small);
}

function canvasToBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("Échec de la création de l'image."))), type, quality),
  );
}

/**
 * Compose le fond 16:9 du ticket : affiche floutée en « cover » + voile, puis l'affiche
 * entière en « contain » dans POSTER_REGION, coins arrondis et ombre portée.
 */
export async function composeTicketBackground(file: File | Blob): Promise<Blob> {
  const img = await decodeImage(file);
  try {
    const { blob, canvas } = await composeTicketBackgroundFrom(img);
    freeCanvas(canvas);
    return blob;
  } finally {
    releaseDrawable(img);
  }
}

/** Compose le fond 16:9 depuis une image déjà décodée. Renvoie aussi le canevas, réutilisable pour l'aperçu. */
export async function composeTicketBackgroundFrom(img: Drawable): Promise<{ blob: Blob; canvas: HTMLCanvasElement }> {
  const canvas = document.createElement("canvas");
  canvas.width = TICKET_W;
  canvas.height = TICKET_H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0B0B12";
  ctx.fillRect(0, 0, TICKET_W, TICKET_H);

  drawBlurredCover(ctx, img);
  ctx.fillStyle = BG_OVERLAY;
  ctx.fillRect(0, 0, TICKET_W, TICKET_H);

  const { w: sw, h: sh } = sizeOf(img);
  const r = containRect(sw, sh, POSTER_REGION);
  const radius = POSTER_REGION.radius;

  // ombre portée
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  ctx.beginPath();
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius);
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.restore();

  // affiche
  ctx.save();
  ctx.beginPath();
  roundRectPath(ctx, r.x, r.y, r.w, r.h, radius);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, r.x, r.y, r.w, r.h);
  ctx.restore();

  // fin liseré lumineux
  ctx.save();
  ctx.beginPath();
  roundRectPath(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, radius);
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  return { blob: await canvasToBlob(canvas, "image/jpeg", 0.88), canvas };
}

/** Réduit une photo d'affiche en JPEG raisonnable (orientation EXIF appliquée) pour l'envoi. */
export async function normalizePoster(file: File | Blob): Promise<Blob> {
  const img = await decodeImage(file, 2048);
  try {
    return await normalizePosterFrom(img);
  } finally {
    releaseDrawable(img);
  }
}

/** JPEG de l'affiche (fond blanc pour la transparence) depuis une image déjà décodée. */
export async function normalizePosterFrom(img: Drawable): Promise<Blob> {
  const { w, h } = sizeOf(img);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const cx = c.getContext("2d")!;
  cx.fillStyle = "#FFFFFF";
  cx.fillRect(0, 0, w, h);
  cx.drawImage(img, 0, 0, w, h);
  try {
    return await canvasToBlob(c, "image/jpeg", 0.9);
  } finally {
    freeCanvas(c);
  }
}

export function drawableSize(img: Drawable) {
  return sizeOf(img);
}

// ---------------------------------------------------------------- polices

function cssVar(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

type Fonts = { display: string; sans: string; mono: string };

async function ensureFonts(): Promise<Fonts> {
  const fonts: Fonts = {
    display: `${cssVar("--font-unbounded", "")}${cssVar("--font-unbounded", "") ? ", " : ""}system-ui, sans-serif`,
    sans: `${cssVar("--font-geist-sans", "")}${cssVar("--font-geist-sans", "") ? ", " : ""}system-ui, sans-serif`,
    mono: `${cssVar("--font-geist-mono", "")}${cssVar("--font-geist-mono", "") ? ", " : ""}ui-monospace, monospace`,
  };
  if (typeof document !== "undefined" && document.fonts) {
    try {
      await Promise.race([
        Promise.all([
          document.fonts.load(`800 46px ${fonts.display}`, "ÉVÉNEMENT 0123"),
          document.fonts.load(`700 28px ${fonts.display}`, "VIP"),
          document.fonts.load(`500 28px ${fonts.sans}`, "sam. 14 déc."),
          document.fonts.load(`600 26px ${fonts.mono}`, "N° 0042"),
          document.fonts.load(`700 30px ${fonts.mono}`, "K7P9Q2XMAB"),
        ]),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
    } catch {
      /* polices système en repli */
    }
  }
  return fonts;
}

// ---------------------------------------------------------------- texte

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid).trimEnd() + "…").width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + "…";
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width <= maxW || !line) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
      if (lines.length === maxLines - 1) {
        line = words.slice(i).join(" ");
        break;
      }
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines).map((l) => ellipsize(ctx, l, maxW));
}

function drawSpacedText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, spacing: number) {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let x = cx - total / 2;
  ctx.textAlign = "left";
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i] + spacing;
  });
}

/** Couleur de texte lisible (noir ou blanc) sur une couleur de fond hex. */
export function readableOn(hex: string): "#0B0B12" | "#FFFFFF" {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#FFFFFF";
  const n = parseInt(m[1], 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // contraste avec blanc vs avec #0B0B12
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.0537) ? "#FFFFFF" : "#0B0B12";
}

// ---------------------------------------------------------------- rendu

export type RenderTicketOptions = {
  /** fond 16:9 composé (ou null : fond de démonstration) */
  bg: Drawable | null;
  eventName: string;
  /** date ISO */
  startsAt: string;
  venue: string;
  typeName: string;
  color: string;
  price: number | null;
  serial: number;
  code: string;
  qrPayload: string;
  kind: TicketKind;
  /** tampon UTILISÉ / ANNULÉ par-dessus le ticket */
  status?: TicketStatus;
  /** facteur d'échelle du canevas (aperçu plus léger : 0.5) */
  scale?: number;
};

function drawFallbackBg(ctx: CanvasRenderingContext2D) {
  const g = ctx.createLinearGradient(0, 0, TICKET_W, TICKET_H);
  g.addColorStop(0, "#2A1B6B");
  g.addColorStop(0.55, "#5A1F45");
  g.addColorStop(1, "#4A3210");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TICKET_W, TICKET_H);
  ctx.fillStyle = BG_OVERLAY;
  ctx.fillRect(0, 0, TICKET_W, TICKET_H);
}

/**
 * Fond du ticket. Un fond 16:9 couvre tout le ticket ; un ANCIEN fond portrait (1080×1920)
 * est posé entier en « contain » dans la zone principale, sur fond sombre, sans déformation.
 */
function drawBackground(ctx: CanvasRenderingContext2D, bg: Drawable | null) {
  if (!bg) return drawFallbackBg(ctx);
  const { w, h } = sizeOf(bg);
  if (w / h >= LANDSCAPE_MIN_RATIO) {
    ctx.drawImage(bg, 0, 0, TICKET_W, TICKET_H);
    return;
  }
  ctx.fillStyle = BG_FALLBACK;
  ctx.fillRect(0, 0, TICKET_W, TICKET_H);
  const r = containRect(w, h, MAIN);
  ctx.drawImage(bg, r.x, r.y, r.w, r.h);
}

function withAlpha(ctx: CanvasRenderingContext2D, alpha: number, fn: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = alpha;
  fn();
  ctx.globalAlpha = prev;
}

function drawQr(ctx: CanvasRenderingContext2D, payload: string, fonts: Fonts) {
  // carte blanche arrondie : zone de silence généreuse, lisible de nuit
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  roundRectPath(ctx, QR_CARD.x, QR_CARD.y, QR_CARD.size, QR_CARD.size, QR_CARD.radius);
  ctx.fillStyle = QR_CARD.fill;
  ctx.fill();
  ctx.restore();
  if (!payload.trim()) {
    // ticket utilisé / annulé : le serveur ne fournit plus de QR, on n'en dessine aucun
    ctx.fillStyle = "#6B6B7B";
    ctx.font = `700 30px ${fonts.sans}`;
    ctx.textAlign = "center";
    ctx.fillText("QR désactivé", QR.x + QR.size / 2, QR.y + QR.size / 2 + 10);
    ctx.textAlign = "left";
    return;
  }
  const qr = QRCode.create(payload, { errorCorrectionLevel: QR.errorCorrection });
  const count = qr.modules.size;
  const cell = QR.size / (count + QR.margin * 2);
  // un seul chemin → aucun liseré entre modules voisins
  const p = new Path2D();
  for (let r = 0; r < count; r++) {
    let runStart = -1;
    for (let c = 0; c <= count; c++) {
      const dark = c < count && qr.modules.get(r, c);
      if (dark && runStart < 0) runStart = c;
      if (!dark && runStart >= 0) {
        p.rect(QR.x + (QR.margin + runStart) * cell, QR.y + (QR.margin + r) * cell, (c - runStart) * cell, cell + 0.35);
        runStart = -1;
      }
    }
  }
  ctx.fillStyle = "#0B0B12";
  ctx.fill(p);
}

/** Talon assombri + perforation verticale + encoches découpées (transparentes) en haut et en bas. */
function drawStub(ctx: CanvasRenderingContext2D) {
  withAlpha(ctx, STUB.shadeOpacity, () => {
    ctx.fillStyle = STUB.shade;
    ctx.fillRect(STUB.x, STUB.y, STUB.w, STUB.h);
  });
  const nr = PERFORATION.notchRadius;
  ctx.save();
  ctx.strokeStyle = PERFORATION.color;
  ctx.globalAlpha = PERFORATION.opacity;
  ctx.lineWidth = PERFORATION.width;
  ctx.lineCap = "round";
  ctx.setLineDash([PERFORATION.dash, PERFORATION.gap]);
  ctx.beginPath();
  ctx.moveTo(PERFORATION.x, nr + 14);
  ctx.lineTo(PERFORATION.x, TICKET_H - nr - 14);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(PERFORATION.x, 0, nr, 0, Math.PI * 2);
  ctx.moveTo(PERFORATION.x + nr, TICKET_H);
  ctx.arc(PERFORATION.x, TICKET_H, nr, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStamp(ctx: CanvasRenderingContext2D, status: TicketStatus, fonts: Fonts) {
  if (status === "valid") return;
  const label = status === "used" ? "UTILISÉ" : "ANNULÉ";
  const color = status === "used" ? "#C8102E" : "#B45309";
  ctx.save();
  ctx.fillStyle = "rgba(11,11,18,0.35)";
  ctx.fillRect(0, 0, TICKET_W, TICKET_H);
  ctx.translate(MAIN.w / 2, TICKET_H / 2);
  ctx.rotate(-0.18);
  ctx.font = `800 150px ${fonts.display}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(label).width + 120;
  ctx.lineWidth = 14;
  ctx.strokeStyle = color;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  roundRectPath(ctx, -tw / 2, -120, tw, 240, 36);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(label, 0, 8);
  ctx.restore();
}

/** Dessine un ticket complet sur `canvas` (redimensionné à 1920×1080 × scale). */
export async function renderTicket(canvas: HTMLCanvasElement, o: RenderTicketOptions): Promise<void> {
  const fonts = await ensureFonts();
  const scale = o.scale ?? 1;
  canvas.width = Math.round(TICKET_W * scale);
  canvas.height = Math.round(TICKET_H * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingQuality = "high";
  // Convention partagée avec src/server/pdf.ts : `y` des textes = lignes de base, `y` des formes = bord haut.
  ctx.textBaseline = "alphabetic";

  drawBackground(ctx, o.bg);
  drawStub(ctx);
  drawQr(ctx, o.qrPayload ?? "", fonts);

  // code lisible sous le QR
  ctx.fillStyle = CODE_UNDER_QR.color;
  ctx.font = `${CODE_UNDER_QR.weight} ${CODE_UNDER_QR.size}px ${fonts.mono}`;
  drawSpacedText(ctx, o.code, QR_CARD.x + QR_CARD.size / 2, CODE_UNDER_QR.y, CODE_UNDER_QR.letterSpacing);

  const tx = TEXT.x;
  const maxW = TEXT.maxW;
  ctx.textAlign = "left";
  // léger halo sombre sous les textes blancs (contraste garanti sur n'importe quelle affiche)
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 8;

  const en = TEXT.eventName;
  ctx.font = `${en.weight} ${en.size}px ${fonts.display}`;
  ctx.fillStyle = en.color;
  wrapLines(ctx, o.eventName, maxW, en.maxLines).forEach((l, i) => ctx.fillText(l, tx, en.y + i * en.lineHeight));

  const meta = TEXT.meta;
  ctx.font = `${meta.weight} ${meta.size}px ${fonts.sans}`;
  const d = new Date(o.startsAt);
  const dateLine = Number.isNaN(d.getTime()) ? "" : formatEventDate(o.startsAt);
  withAlpha(ctx, meta.opacity, () => {
    ctx.fillStyle = meta.color;
    ctx.fillText(ellipsize(ctx, dateLine, maxW), tx, meta.y);
    ctx.fillText(ellipsize(ctx, o.venue, maxW), tx, meta.y + meta.lineHeight);
  });
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";

  const b = TEXT.badge;
  ctx.font = `${b.weight} ${b.size}px ${fonts.display}`;
  const badgeText = ellipsize(ctx, o.typeName || "Ticket", maxW - b.padX * 2);
  const bw = Math.min(maxW, ctx.measureText(badgeText).width + b.padX * 2);
  ctx.beginPath();
  roundRectPath(ctx, tx, b.y, bw, b.h, b.radius);
  ctx.fillStyle = o.color;
  ctx.fill();
  ctx.fillStyle = readableOn(o.color);
  ctx.fillText(badgeText, tx + b.padX, b.y + b.h / 2 + b.size * 0.35);

  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 8;
  const pr = TEXT.price;
  const priceText = o.kind === "invite" ? "INVITÉ" : formatPrice(o.price);
  let priceSize: number = pr.size;
  ctx.font = `${pr.weight} ${priceSize}px ${fonts.display}`;
  while (priceSize > 24 && ctx.measureText(priceText).width > maxW) {
    priceSize -= 2;
    ctx.font = `${pr.weight} ${priceSize}px ${fonts.display}`;
  }
  ctx.fillStyle = pr.color;
  ctx.fillText(ellipsize(ctx, priceText, maxW), tx, pr.y);

  const se = TEXT.serial;
  ctx.font = `${se.weight} ${se.size}px ${fonts.mono}`;
  withAlpha(ctx, se.opacity, () => {
    ctx.fillStyle = se.color;
    ctx.fillText(formatSerial(o.serial), tx, se.y);
  });

  ctx.font = `500 ${FOOTER.size}px ${fonts.sans}`;
  withAlpha(ctx, FOOTER.opacity, () => {
    ctx.fillStyle = FOOTER.color;
    ctx.fillText(FOOTER.text, tx, FOOTER.y);
  });
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";

  if (o.status && o.status !== "valid") drawStamp(ctx, o.status, fonts);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function ticketToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return canvasToBlob(canvas, "image/png");
}
