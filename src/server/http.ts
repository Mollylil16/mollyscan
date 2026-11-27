import "server-only";

import type { NextRequest } from "next/server";
import type { z } from "zod";
import type { ApiError } from "@/types/contracts";

/** Erreur métier transformée en réponse ApiError par `handle()`. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const badRequest = (message = "Requête invalide.", code = "bad_request") => new HttpError(400, code, message);
export const unauthorized = (message = "Authentification requise.", code = "unauthorized") =>
  new HttpError(401, code, message);
export const forbidden = (message = "Accès refusé.", code = "forbidden") => new HttpError(403, code, message);
export const notFound = (message = "Introuvable.", code = "not_found") => new HttpError(404, code, message);
export const conflict = (message: string, code = "conflict") => new HttpError(409, code, message);

const NO_STORE = { "Cache-Control": "no-store" };

export function json<T>(data: T, init?: { status?: number; headers?: Record<string, string> }): Response {
  return Response.json(data, { status: init?.status ?? 200, headers: { ...NO_STORE, ...init?.headers } });
}

export function errorResponse(status: number, code: string, message: string, headers?: Record<string, string>) {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/**
 * Enveloppe un route handler : convertit HttpError en ApiError, et toute autre erreur en 500
 * générique (le détail est journalisé côté serveur, jamais renvoyé au client).
 */
export function handle<C>(fn: (req: NextRequest, ctx: C) => Promise<Response>) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        return errorResponse(err.status, err.code, err.message, err.headers);
      }
      const e = err as { name?: string; message?: string; code?: string };
      console.error(`[api] ${req.method} ${req.nextUrl.pathname} :`, e?.name ?? "Error", e?.code ?? "", e?.message ?? "");
      return errorResponse(500, "internal", "Erreur interne. Réessayez dans un instant.");
    }
  };
}

/**
 * Refuse les requêtes d'écriture venant d'un autre site (CSRF) : en-tête Origin d'un autre hôte
 * ou Sec-Fetch-Site « cross-site ».
 */
export function assertSameOrigin(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") throw forbidden("Origine refusée.", "bad_origin");
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw forbidden("Origine refusée.", "bad_origin");
  }
  if (!host || originHost !== host) throw forbidden("Origine refusée.", "bad_origin");
}

const MAX_JSON_BYTES = 64 * 1024;

/** Lit et valide un corps JSON. Exige Content-Type: application/json (bloque les formulaires cross-site). */
export async function readJson<S extends z.ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  assertSameOrigin(req);
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "Le corps doit être en JSON.");
  }
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new HttpError(413, "payload_too_large", "Requête trop volumineuse.");
  let raw: unknown;
  try {
    raw = text.length ? JSON.parse(text) : {};
  } catch {
    throw badRequest("JSON invalide.", "invalid_json");
  }
  return parseWith(schema, raw);
}

export function parseWith<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path?.length ? ` (${issue.path.join(".")})` : "";
    throw badRequest(`${issue?.message ?? "Données invalides."}${where}`, "validation_error");
  }
  return result.data;
}

/** Valide les paramètres d'URL (query string). */
export function readQuery<S extends z.ZodType>(req: NextRequest, schema: S): z.infer<S> {
  const raw: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    raw[key] = value;
  });
  return parseWith(schema, raw);
}

/** IP client : premier élément de x-forwarded-for (positionné par Vercel), sinon x-real-ip. */
export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  const ip = fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
  return ip.slice(0, 64);
}

/** Échec d'un appel Supabase : on journalise le code, jamais la requête complète. */
export function dbError(context: string, error: { code?: string; message?: string } | null): never {
  const e = new Error(`${context}: ${error?.message ?? "erreur base"}`) as Error & { code?: string };
  e.code = error?.code;
  throw e;
}
