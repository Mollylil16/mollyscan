/**
 * Outils de la recette E2E. Aucune valeur secrète n'est écrite ici ni journalisée :
 * les variables sont lues depuis `.env.local` comme le fait Next (`@next/env`).
 */
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ApiError } from "@/types/contracts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// Même ordre que `next dev` (.env, .env.local, .env.development…). `@next/env` ignore .env.local
// quand NODE_ENV=test (cas de vitest), d'où vite.loadEnv. Les variables déjà définies priment.
for (const [k, v] of Object.entries(loadEnv("development", ROOT, ""))) process.env[k] ??= v;

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variable manquante pour la recette : ${name}`);
  return v;
}

export const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
export const SUPABASE_URL = need("NEXT_PUBLIC_SUPABASE_URL");
const ANON_KEY = need("NEXT_PUBLIC_SUPABASE_ANON_KEY");
export const APP_URL = need("NEXT_PUBLIC_APP_URL").replace(/\/+$/, "");

// Garde-fou : la recette écrit (inscriptions, ventes…) ; jamais contre le site publié.
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE_URL)) {
  throw new Error(`E2E_BASE_URL doit pointer vers un serveur local (reçu : ${BASE_URL}).`);
}

/** Client service role : uniquement pour vérifier et nettoyer. */
export function serviceClient(): SupabaseClient {
  return createClient(SUPABASE_URL, need("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Préfixe des comptes de test : tout compte qui le porte est supprimable par la purge. */
export const E2E_EMAIL_RE = /^e2e\+[0-9a-z-]+@mollyscan\.test$/i;
export const E2E_RUN = `${Date.now()}`;

// ---------- Session organisateur ----------

/**
 * Session organisateur construite EXACTEMENT comme dans le navigateur : client `@supabase/ssr`
 * avec un pot à cookies en mémoire. Les cookies `sb-<ref>-auth-token[.N]` qu'il écrit sont ceux
 * que `requireUser()` relit côté serveur ; on les renvoie tels quels dans l'en-tête Cookie.
 */
export class OrganizerSession {
  readonly jar = new Map<string, string>();
  readonly supabase: SupabaseClient;
  userId = "";

  constructor(readonly email: string, readonly password: string) {
    this.supabase = createServerClient(SUPABASE_URL, ANON_KEY, {
      cookies: {
        getAll: () => [...this.jar].map(([name, value]) => ({ name, value })),
        setAll: (cookies) => {
          for (const { name, value, options } of cookies) {
            if (!value || options?.maxAge === 0) this.jar.delete(name);
            else this.jar.set(name, value);
          }
        },
      },
    }) as unknown as SupabaseClient;
  }

  async signUp(data: { full_name: string; phone: string; org_name: string | null }) {
    const { data: res, error } = await this.supabase.auth.signUp({
      email: this.email,
      password: this.password,
      options: { data },
    });
    if (error) throw new Error(`signUp : ${error.message}`);
    if (!res.user) throw new Error("signUp : aucun utilisateur");
    this.userId = res.user.id;
    if (!res.session) {
      // « Confirm email » activé : pas de session directe.
      throw new Error("signUp sans session (la confirmation d'e-mail est-elle activée ?)");
    }
    return res;
  }

  cookieHeader(): string {
    return [...this.jar].map(([n, v]) => `${n}=${v}`).join("; ");
  }
}

// ---------- HTTP ----------

export interface HttpResult<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
  raw: Uint8Array;
}

export async function http<T = unknown>(
  path: string,
  init: { method?: string; json?: unknown; cookie?: string; headers?: Record<string, string> } = {},
): Promise<HttpResult<T>> {
  const headers: Record<string, string> = { ...init.headers };
  if (init.cookie) headers.cookie = init.cookie;
  let body: string | undefined;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method: init.method ?? (body ? "POST" : "GET"),
    headers,
    body,
    redirect: "manual",
  });
  const raw = new Uint8Array(await res.arrayBuffer());
  const type = res.headers.get("content-type") ?? "";
  let parsed: unknown = raw;
  if (type.includes("application/json")) parsed = JSON.parse(new TextDecoder().decode(raw));
  else if (type.startsWith("text/")) parsed = new TextDecoder().decode(raw);
  return { status: res.status, headers: res.headers, body: parsed as T, raw };
}

/** Code d'erreur d'une réponse ApiError (undefined si la réponse n'en est pas une). */
export function errorCode(res: HttpResult<unknown>): string | undefined {
  const body = res.body as Partial<ApiError> | null;
  return body && typeof body === "object" ? body.error?.code : undefined;
}

/**
 * Charge utile QR signée, recalculée indépendamment du serveur (même définition que
 * ARCHITECTURE.md). Les tickets du lot n'ont plus de version numérique publique : c'est la seule
 * façon pour la recette d'obtenir le QR imprimé. Le secret n'est jamais journalisé.
 */
export function qrPayloadFor(eventId: string, code: string): string {
  const sig = createHmac("sha256", need("TICKET_SIGNING_SECRET"))
    .update(`${eventId}.${code}`)
    .digest("base64url")
    .slice(0, 16);
  return `MS1.${code}.${sig}`;
}

/** Session scanneur : cookie httpOnly `ms_scanner` posé par /api/scanner/login. */
export class ScannerSession {
  cookie = "";
  constructor(readonly ip: string) {}

  async login(accessCode: string) {
    const res = await http("/api/scanner/login", { json: { accessCode }, headers: { "x-forwarded-for": this.ip } });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ms_scanner="));
    if (set) this.cookie = set.split(";")[0];
    return res;
  }

  call<T = unknown>(path: string, json?: unknown) {
    return http<T>(path, { json, cookie: this.cookie, headers: { "x-forwarded-for": this.ip } });
  }
}

// ---------- Nettoyage ----------

async function listAllPaths(svc: SupabaseClient, prefix: string): Promise<string[]> {
  const out: string[] = [];
  const { data, error } = await svc.storage.from("posters").list(prefix, { limit: 1000 });
  if (error) throw new Error(`storage.list(${prefix}) : ${error.message}`);
  for (const item of data ?? []) {
    const path = `${prefix}/${item.name}`;
    // un « dossier » n'a pas d'id
    if (item.id) out.push(path);
    else out.push(...(await listAllPaths(svc, path)));
  }
  return out;
}

/** Supprime les fichiers `posters/{uid}/…` puis le compte (la cascade nettoie le reste). */
export async function deleteTestUser(svc: SupabaseClient, userId: string) {
  const paths = await listAllPaths(svc, userId);
  if (paths.length) {
    const { error } = await svc.storage.from("posters").remove(paths);
    if (error) throw new Error(`storage.remove : ${error.message}`);
  }
  const { error } = await svc.auth.admin.deleteUser(userId);
  if (error && !/not.?found/i.test(error.message)) throw new Error(`deleteUser : ${error.message}`);
}

/** Tous les comptes de test encore présents (y compris ceux d'une exécution interrompue). */
export async function listTestUsers(svc: SupabaseClient): Promise<{ id: string; email: string }[]> {
  const found: { id: string; email: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await svc.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers : ${error.message}`);
    for (const u of data.users) if (u.email && E2E_EMAIL_RE.test(u.email)) found.push({ id: u.id, email: u.email });
    if (data.users.length < 1000) return found;
  }
}

export async function purgeTestData(svc: SupabaseClient, ips: string[] = []) {
  for (const u of await listTestUsers(svc)) await deleteTestUser(svc, u.id);
  // tentatives de connexion scanneur faites depuis les IP fictives de la recette (TEST-NET-2)
  const { error } = await svc.from("login_attempts").delete().like("ip", "198.51.100.%");
  if (error) throw new Error(`login_attempts : ${error.message}`);
  if (ips.length) {
    const { error: e2 } = await svc.from("login_attempts").delete().in("ip", ips);
    if (e2) throw new Error(`login_attempts : ${e2.message}`);
  }
}
