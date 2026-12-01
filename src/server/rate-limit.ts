import "server-only";

import { admin } from "./db";
import { dbError, HttpError } from "./http";

/**
 * Connexion scanneur. Seuil par IP relevé à 20 échecs / 15 min : au portail, plusieurs téléphones
 * sortent souvent par la même IP (NAT de l'opérateur ou du Wi-Fi). Plafond global de 300 échecs
 * toutes IP confondues sur la même fenêtre (force brute distribuée).
 * Comptage et enregistrement sont atomiques côté SQL (login_attempt_begin, verrou consultatif).
 */
export const LOGIN_MAX_FAILURES_PER_IP = 20;
export const LOGIN_MAX_FAILURES_GLOBAL = 300;
export const LOGIN_WINDOW_MINUTES = 15;

/** Enregistre la tentative (comme échec) si elle est autorisée ; 429 sinon. Renvoie l'id à requalifier. */
export async function beginLoginAttempt(ip: string): Promise<number> {
  const { data, error } = await admin().rpc("login_attempt_begin", {
    p_ip: ip,
    p_max_per_ip: LOGIN_MAX_FAILURES_PER_IP,
    p_max_global: LOGIN_MAX_FAILURES_GLOBAL,
    p_window_seconds: LOGIN_WINDOW_MINUTES * 60,
  });
  if (error) dbError("login_attempt_begin", error);
  const res = data as { allowed: boolean; attemptId?: number; scope?: "ip" | "global" };
  if (!res.allowed) {
    throw new HttpError(
      429,
      "too_many_attempts",
      res.scope === "global"
        ? `Trop de tentatives de connexion en ce moment. Réessayez dans ${LOGIN_WINDOW_MINUTES} minutes.`
        : `Trop de tentatives. Réessayez dans ${LOGIN_WINDOW_MINUTES} minutes.`,
      { "Retry-After": String(LOGIN_WINDOW_MINUTES * 60) },
    );
  }
  return res.attemptId!;
}

export async function markLoginSucceeded(attemptId: number): Promise<void> {
  const { error } = await admin().rpc("login_attempt_succeeded", { p_attempt_id: attemptId });
  if (error) dbError("login_attempt_succeeded", error);
}

/**
 * Limiteur générique à fenêtre glissante (table rate_hits). `bucket` identifie le compteur,
 * ex. `ticket:ip:1.2.3.4`. 429 au-delà de `max` appels sur `windowSeconds`.
 */
export async function rateLimit(bucket: string, max: number, windowSeconds: number, message?: string): Promise<void> {
  const { data, error } = await admin().rpc("rate_limit_hit", {
    p_bucket: bucket.slice(0, 200),
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) dbError("rate_limit_hit", error);
  if (data !== true) {
    throw new HttpError(429, "rate_limited", message ?? "Trop de requêtes. Réessayez dans un instant.", {
      "Retry-After": String(windowSeconds),
    });
  }
}
