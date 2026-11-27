"use client";

import type { ApiError } from "@/types/contracts";

/** Erreur d'appel API normalisée. `status` = 0 quand la requête n'a pas abouti (réseau, délai). */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
  get isNetwork() {
    return this.status === 0;
  }
}

const FALLBACK_MESSAGES: Record<number, string> = {
  400: "Certaines informations ne sont pas valides. Vérifiez le formulaire.",
  401: "Votre session a expiré. Reconnectez-vous.",
  403: "Vous n'avez pas l'autorisation de faire cette action.",
  404: "Élément introuvable. Il a peut-être été supprimé.",
  409: "Cette action a déjà été faite.",
  413: "Le fichier est trop lourd.",
  429: "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
};

export const NETWORK_MESSAGE = "Pas de connexion au serveur. Vérifiez votre réseau et réessayez.";

type Options = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** délai maximal en ms (défaut 20 s) */
  timeoutMs?: number;
};

async function rawFetch(path: string, opts: Options = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), opts.timeoutMs ?? 20_000);
  const onAbort = () => ctrl.abort(opts.signal?.reason);
  opts.signal?.addEventListener("abort", onAbort);
  try {
    return await fetch(path, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers: opts.body === undefined ? { Accept: "application/json" } : { "Content-Type": "application/json", Accept: "application/json" },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: "same-origin",
      cache: "no-store",
      signal: ctrl.signal,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw e; // annulation volontaire : on laisse remonter l'AbortError
    const timedOut = e instanceof DOMException && (e.name === "TimeoutError" || ctrl.signal.reason?.name === "TimeoutError");
    throw new ApiClientError(
      0,
      timedOut ? "timeout" : "network",
      timedOut ? "Le serveur met trop de temps à répondre. Vérifiez votre réseau et réessayez." : NETWORK_MESSAGE,
    );
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

async function toError(res: Response): Promise<ApiClientError> {
  let code = `http_${res.status}`;
  let message = FALLBACK_MESSAGES[res.status] ?? "Une erreur est survenue. Réessayez dans un instant.";
  try {
    const data = (await res.json()) as Partial<ApiError>;
    if (data?.error?.message) message = data.error.message;
    if (data?.error?.code) code = data.error.code;
  } catch {
    /* réponse non JSON */
  }
  return new ApiClientError(res.status, code, message);
}

/** Appel JSON typé vers nos routes /api. Lève ApiClientError en cas d'échec. */
export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const res = await rawFetch(path, opts);
  if (!res.ok) throw await toError(res);
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiClientError(res.status, "bad_json", "Réponse inattendue du serveur. Réessayez.");
  }
}

/** Télécharge un fichier (PDF, CSV) et déclenche l'enregistrement côté navigateur. */
export async function downloadFile(path: string, fallbackName: string, opts: { timeoutMs?: number } = {}): Promise<void> {
  const res = await rawFetch(path, { timeoutMs: opts.timeoutMs ?? 180_000 });
  if (!res.ok) throw await toError(res);
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const name = match ? decodeURIComponent(match[1]) : fallbackName;
  saveBlob(blob, name);
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return "Une erreur est survenue. Réessayez.";
}
