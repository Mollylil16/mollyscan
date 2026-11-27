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

const TZ = "Africa/Dakar";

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

/** Normalise un numéro pour wa.me : chiffres uniquement, indicatif inclus (défaut Sénégal 221). */
export function normalizePhone(input: string, defaultCountry = "221"): string {
  let d = input.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.length <= 9) d = defaultCountry + d.replace(/^0/, "");
  return d.replace(/\D/g, "");
}
