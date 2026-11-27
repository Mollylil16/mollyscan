import "server-only";

import { admin } from "./db";
import { dbError, HttpError } from "./http";

/** Connexion scanneur : 8 échecs par IP sur 15 min → 429. */
export const LOGIN_MAX_FAILURES = 8;
export const LOGIN_WINDOW_MINUTES = 15;

export async function assertLoginAllowed(ip: string): Promise<void> {
  const since = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60_000).toISOString();
  const { count, error } = await admin()
    .from("login_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip", ip)
    .eq("success", false)
    .gte("created_at", since);
  if (error) dbError("assertLoginAllowed", error);
  if ((count ?? 0) >= LOGIN_MAX_FAILURES) {
    throw new HttpError(
      429,
      "too_many_attempts",
      `Trop de tentatives. Réessayez dans ${LOGIN_WINDOW_MINUTES} minutes.`,
      { "Retry-After": String(LOGIN_WINDOW_MINUTES * 60) },
    );
  }
}

export async function recordLoginAttempt(ip: string, success: boolean): Promise<void> {
  const { error } = await admin().from("login_attempts").insert({ ip, success });
  if (error) dbError("recordLoginAttempt", error);
  // Purge opportuniste des tentatives de plus de 24 h (la table reste petite sur le plan gratuit).
  if (Math.random() < 0.05) {
    const cutoff = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { error: purgeError } = await admin().from("login_attempts").delete().lt("created_at", cutoff);
    if (purgeError) console.error("[rate-limit] purge :", purgeError.message);
  }
}
