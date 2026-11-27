import "server-only";

/**
 * Lecture paresseuse des variables d'environnement serveur.
 * Une variable manquante lève une erreur générique (le nom seul est journalisé, jamais la valeur).
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variable d'environnement manquante : ${name}`);
  }
  return value;
}

export const env = {
  ticketSigningSecret: () => required("TICKET_SIGNING_SECRET"),
  scannerSessionSecret: () => required("SCANNER_SESSION_SECRET"),
  accessCodePepper: () => required("ACCESS_CODE_PEPPER"),
  appUrl: () => required("NEXT_PUBLIC_APP_URL").replace(/\/+$/, ""),
  isProduction: () => process.env.NODE_ENV === "production",
};
