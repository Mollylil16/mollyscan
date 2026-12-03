/** Formatage partagé (FR, FCFA, fuseau Afrique de l'Ouest = UTC). */

export function formatFCFA(amount: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(amount).replace(/ | /g, " ")} FCFA`;
}

export function formatPrice(price: number | null): string {
  return price === null ? "INVITÉ" : formatFCFA(price);
}

export function formatSerial(serial: number): string {
  return `N° ${String(serial).padStart(4, "0")}`;
}

const TZ = "Africa/Abidjan";

export function formatEventDate(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TZ,
  }).format(new Date(iso));
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
}

/** Normalise un numéro pour wa.me : chiffres uniquement, indicatif inclus (défaut Côte d’Ivoire 225). */
export function normalizePhone(input: string, defaultCountry = "225"): string {
  let d = input.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.length <= 10) d = defaultCountry + d;
  return d.replace(/\D/g, "");
}

/** Numéro Wave par défaut de la plateforme (reçoit la revente si l'événement n'en définit pas). */
export const DEFAULT_WAVE_NUMBER = "0705019509";
export const MAX_PRINT_DOWNLOADS = 5;

/** Affichage lisible d'un numéro local : "07 05 01 95 09". */
export function formatLocalPhone(digits: string): string {
  return digits.replace(/\D/g, "").replace(/(\d{2})(?=\d)/g, "$1 ").trim();
}
export const ORDER_TTL_HOURS = 24;

/** Lien Wave Business valide (https://pay.wave.com/...). */
export const WAVE_PAY_LINK_RE = /^https:\/\/pay\.wave\.com\/[A-Za-z0-9_./-]+\/?$/;

/** Lien Wave Business avec le montant pré-rempli (paramètre ?amount=). */
export function waveAmountLink(payLink: string, amount: number): string {
  const u = new URL(payLink);
  u.searchParams.set("amount", String(Math.round(amount)));
  return u.toString();
}
