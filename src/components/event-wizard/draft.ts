import { DEFAULT_TYPE_COLORS, INVITE_COLOR } from "@/lib/ticket-layout";
import { DEFAULT_WAVE_NUMBER, WAVE_PAY_LINK_RE } from "@/lib/format";
import type { CreateEventInput, TicketKind } from "@/types/contracts";

export type InfoDraft = { name: string; venue: string; city: string; date: string; time: string; description: string };

export type CategoryDraft = {
  key: string;
  name: string;
  kind: TicketKind;
  /** chiffres uniquement */
  price: string;
  quantity: number;
  /** quota vendu en ligne (chiffres), payant uniquement */
  online: string;
  color: string;
};

export type TicketsDraft = {
  categories: CategoryDraft[];
  allowResale: boolean;
  resaleLimit: string;
  /** chiffres uniquement : numéro Wave qui reçoit les paiements (revente et vente en ligne) */
  waveNumber: string;
  /** encaissement Wave : lien Wave Business (montant pré-rempli) ou numéro */
  waveMode: "link" | "number";
  wavePayLink: string;
  /** vente en ligne sur la page publique /e/:slug */
  onlineEnabled: boolean;
  /** visible dans la vitrine publique MollyScan (/evenements) */
  listed: boolean;
};

export type PosterDraft = {
  file: File;
  /** affiche normalisée (JPEG, orientation appliquée) envoyée au stockage */
  poster: Blob;
  /** fond 1920×1080 (16:9) composé */
  background: Blob;
  /** fond 16:9 déjà dessiné, réutilisé tel quel pour l'aperçu */
  bitmap: ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  aspect: number;
  originalUrl: string;
  backgroundUrl: string;
};

export const MAX_PER_TYPE = 5000;
export const MAX_TOTAL = 10000;

let seq = 0;
export function newKey() {
  seq += 1;
  return `c${Date.now().toString(36)}${seq}`;
}

export function nextPaidColor(used: string[]): string {
  return DEFAULT_TYPE_COLORS.find((c) => !used.includes(c)) ?? DEFAULT_TYPE_COLORS[used.length % DEFAULT_TYPE_COLORS.length];
}

export function newCategory(kind: TicketKind, existing: CategoryDraft[]): CategoryDraft {
  const paidCount = existing.filter((c) => c.kind === "paid").length;
  if (kind === "invite") {
    return { key: newKey(), name: "Invités", kind: "invite", price: "", quantity: 20, online: "", color: INVITE_COLOR };
  }
  const names = ["Standard", "VIP", "VVIP", "Carré Or", "Tarif 5"];
  return {
    key: newKey(),
    name: names[paidCount] ?? `Tarif ${paidCount + 1}`,
    kind: "paid",
    price: "",
    quantity: paidCount === 0 ? 100 : 50,
    online: "",
    color: nextPaidColor(existing.map((c) => c.color)),
  };
}

export function initialTickets(): TicketsDraft {
  return {
    categories: [{ key: "c0", name: "Standard", kind: "paid", price: "", quantity: 100, online: "", color: DEFAULT_TYPE_COLORS[0] }],
    allowResale: false,
    resaleLimit: "",
    waveNumber: DEFAULT_WAVE_NUMBER,
    waveMode: "number",
    wavePayLink: "",
    onlineEnabled: false,
    listed: true,
  };
}

export const initialInfo: InfoDraft = { name: "", venue: "", city: "", date: "", time: "21:00", description: "" };

export function totalTickets(cats: CategoryDraft[]): number {
  return cats.reduce((s, c) => s + (Number.isFinite(c.quantity) ? c.quantity : 0), 0);
}

export function onlineQty(c: CategoryDraft, enabled: boolean): number {
  return enabled && c.kind === "paid" ? parseInt(c.online || "0", 10) || 0 : 0;
}

export function totalOnline(cats: CategoryDraft[], enabled: boolean): number {
  return cats.reduce((s, c) => s + onlineQty(c, enabled), 0);
}

export function potentialRevenue(cats: CategoryDraft[], onlineEnabled = false): number {
  return cats.reduce(
    (s, c) => s + (c.kind === "paid" ? (parseInt(c.price || "0", 10) || 0) * (c.quantity + onlineQty(c, onlineEnabled)) : 0),
    0,
  );
}

/** Nom qui évoque une catégorie payante : signalé s'il est réglé en « Invité spécial ». */
export function looksPaidName(name: string): boolean {
  return /(^|[^a-zà-ÿ])(vip|vvip|premium|gold|platinum|carr[ée]|loge|standard|normal|pass|early|table)([^a-zà-ÿ]|$)/i.test(name);
}

/** Date + heure saisies, interprétées à l'heure d'Abidjan (GMT, UTC+0) : ce qui est saisi est ce qui est imprimé. */
export function toStartsAt(info: InfoDraft): string {
  return new Date(`${info.date}T${info.time || "00:00"}:00.000Z`).toISOString();
}

export type InfoErrors = Partial<Record<keyof InfoDraft, string>>;

export function validateInfo(info: InfoDraft): InfoErrors {
  const e: InfoErrors = {};
  const name = info.name.trim();
  if (name.length < 2) e.name = "Donnez un nom à votre événement (2 caractères minimum).";
  else if (name.length > 120) e.name = "120 caractères maximum.";
  const venue = info.venue.trim();
  if (venue.length < 2) e.venue = "Indiquez le lieu.";
  else if (venue.length > 160) e.venue = "160 caractères maximum.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(info.date)) e.date = "Choisissez la date.";
  if (!/^\d{2}:\d{2}$/.test(info.time)) e.time = "Choisissez l'heure.";
  if (info.description.length > 2000) e.description = "2 000 caractères maximum.";
  if (info.city.trim().length > 60) e.city = "60 caractères maximum.";
  return e;
}

export type CategoryErrors = Partial<Record<"name" | "price" | "quantity" | "online", string>>;
export type TicketsErrors = { byKey: Record<string, CategoryErrors>; global?: string; resaleLimit?: string; waveNumber?: string; online?: string };

export function validateTickets(t: TicketsDraft): TicketsErrors {
  const byKey: Record<string, CategoryErrors> = {};
  const seen = new Set<string>();
  for (const c of t.categories) {
    const er: CategoryErrors = {};
    const n = c.name.trim();
    if (!n) er.name = "Nommez cette catégorie.";
    else if (n.length > 40) er.name = "40 caractères maximum.";
    else if (seen.has(n.toLowerCase())) er.name = "Ce nom est déjà utilisé.";
    seen.add(n.toLowerCase());
    if (c.kind === "paid") {
      const p = parseInt(c.price || "0", 10);
      if (!p || p <= 0) er.price = "Indiquez un prix en FCFA.";
    }
    if (c.kind === "paid" && t.onlineEnabled && (parseInt(c.online || "0", 10) || 0) > MAX_PER_TYPE)
      er.online = `${MAX_PER_TYPE.toLocaleString("fr-FR")} billets en ligne maximum.`;
    if (!Number.isInteger(c.quantity) || c.quantity < 1) er.quantity = "Au moins 1 ticket.";
    else if (c.quantity > MAX_PER_TYPE) er.quantity = `${MAX_PER_TYPE.toLocaleString("fr-FR")} tickets maximum par catégorie.`;
    if (Object.keys(er).length) byKey[c.key] = er;
  }
  const res: TicketsErrors = { byKey };
  if (t.categories.length === 0) res.global = "Ajoutez au moins une catégorie de tickets.";
  else if (totalTickets(t.categories) > MAX_TOTAL) res.global = `Un événement peut compter ${MAX_TOTAL.toLocaleString("fr-FR")} tickets au maximum.`;
  if (t.allowResale && t.resaleLimit && !(parseInt(t.resaleLimit, 10) > 0)) res.resaleLimit = "Indiquez un nombre positif, ou laissez vide.";
  if (t.onlineEnabled && totalOnline(t.categories, true) === 0)
    res.online = "Indiquez au moins une catégorie payante avec des billets « Vendus en ligne ».";
  if (t.allowResale || t.onlineEnabled) {
    if (t.waveMode === "link") {
      const c = t.wavePayLink.replace(/\s+/g, "").split(/[?#]/)[0];
      if (!c || c.length > 300 || !WAVE_PAY_LINK_RE.test(c)) res.waveNumber = "Lien Wave Business invalide : il doit commencer par https://pay.wave.com/";
    } else if (!/^\d{8,15}$/.test(t.waveNumber)) res.waveNumber = "Numéro Wave à 10 chiffres, par exemple 07 05 01 95 09.";
  }
  return res;
}

export function hasTicketErrors(e: TicketsErrors) {
  return !!e.global || !!e.resaleLimit || !!e.waveNumber || !!e.online || Object.keys(e.byKey).length > 0;
}

export function toCreateInput(info: InfoDraft, t: TicketsDraft, clientRef?: string): CreateEventInput {
  return {
    clientRef,
    waveNumber: t.allowResale || t.onlineEnabled ? t.waveNumber : null,
    wavePayLink: (t.allowResale || t.onlineEnabled) && t.waveMode === "link" ? t.wavePayLink.replace(/\s+/g, "").split(/[?#]/)[0] : null,
    name: info.name.trim(),
    venue: info.venue.trim(),
    city: info.city.trim() || null,
    listed: t.onlineEnabled && t.listed,
    startsAt: toStartsAt(info),
    description: info.description.trim() || null,
    allowResale: t.allowResale,
    resaleLimit: t.allowResale && t.resaleLimit ? parseInt(t.resaleLimit, 10) : null,
    ticketTypes: t.categories.map((c) => ({
      name: c.name.trim(),
      kind: c.kind,
      price: c.kind === "paid" ? parseInt(c.price, 10) : null,
      quantity: c.quantity,
      onlineQuantity: onlineQty(c, t.onlineEnabled),
      color: c.color,
    })),
  };
}

/** « 5 000 » pendant la saisie */
export function formatDigits(d: string): string {
  if (!d) return "";
  return new Intl.NumberFormat("fr-FR").format(parseInt(d, 10)).replace(/ | /g, " ");
}
