import "server-only";

import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { admin } from "./db";
import { env } from "./env";
import { dbError, unauthorized } from "./http";
import { EVENT_COLUMNS, SCANNER_COLUMNS, type EventRow, type ScannerRow } from "./rows";

/**
 * Session scanneur : cookie httpOnly signé (HS256, SCANNER_SESSION_SECRET), portée = un événement.
 * Le jeton n'est qu'un indice : à chaque requête on relit le scanneur en base (révocation immédiate,
 * droit de revente à jour).
 */

export const SCANNER_COOKIE = "ms_scanner";
const TTL_SECONDS = 18 * 60 * 60;
const ISSUER = "mollyscan";
const AUDIENCE = "scanner";

interface SessionClaims {
  sid: string; // scanner id
  eid: string; // event id
  rs: boolean; // droit de revente au moment de la connexion (indicatif)
}

function key(): Uint8Array {
  return new TextEncoder().encode(env.scannerSessionSecret());
}

export async function signScannerToken(claims: SessionClaims): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${TTL_SECONDS}s`)
    .sign(key());
}

export async function verifyScannerToken(token: string): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.sid !== "string" || typeof payload.eid !== "string") return null;
    return { sid: payload.sid, eid: payload.eid, rs: payload.rs === true };
  } catch {
    return null;
  }
}

export async function setScannerSession(claims: SessionClaims): Promise<void> {
  const token = await signScannerToken(claims);
  const store = await cookies();
  store.set(SCANNER_COOKIE, token, {
    httpOnly: true,
    secure: env.isProduction(),
    sameSite: "lax",
    path: "/",
    maxAge: TTL_SECONDS,
  });
}

export async function clearScannerSession(): Promise<void> {
  const store = await cookies();
  store.set(SCANNER_COOKIE, "", { httpOnly: true, secure: env.isProduction(), sameSite: "lax", path: "/", maxAge: 0 });
}

/** Scanneur actif + son événement, revérifiés en base. 401 sinon (cookie effacé). */
export async function requireScanner(): Promise<{ scanner: ScannerRow; event: EventRow }> {
  const store = await cookies();
  const token = store.get(SCANNER_COOKIE)?.value;
  const claims = token ? await verifyScannerToken(token) : null;
  if (!claims) throw unauthorized("Session scanneur absente ou expirée.", "scanner_session_invalid");

  const { data: scanner, error } = await admin()
    .from("scanners")
    .select(SCANNER_COLUMNS)
    .eq("id", claims.sid)
    .eq("event_id", claims.eid)
    .maybeSingle<ScannerRow>();
  if (error) dbError("requireScanner", error);
  if (!scanner || !scanner.active) {
    await clearScannerSession();
    throw unauthorized("Accès scanneur révoqué.", "scanner_revoked");
  }

  const { data: event, error: eventError } = await admin()
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", scanner.event_id)
    .maybeSingle<EventRow>();
  if (eventError) dbError("requireScanner:event", eventError);
  if (!event) {
    await clearScannerSession();
    throw unauthorized("Événement introuvable.", "scanner_session_invalid");
  }
  return { scanner, event };
}
