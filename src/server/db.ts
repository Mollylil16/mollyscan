import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { dbError } from "./http";

let adminClient: SupabaseClient | null = null;

/**
 * Client service role (contourne la RLS). N'appeler qu'APRÈS contrôle des droits :
 * `requireEventOwner()` côté organisateur, `requireScanner()` côté scanneur.
 */
export function admin(): SupabaseClient {
  adminClient ??= createSupabaseAdminClient();
  return adminClient;
}

export const POSTERS_BUCKET = "posters";
export const SIGNED_URL_TTL_SECONDS = 3600;

/** PostgREST plafonne à 1000 lignes par requête : on pagine. */
export async function fetchAll<T>(
  context: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) dbError(context, error);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
}

/** URLs signées (≈1 h) pour une liste de chemins ; les chemins null donnent null. */
export async function signPaths(paths: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const { data, error } = await admin().storage.from(POSTERS_BUCKET).createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
  if (error) {
    // Une image manquante ne doit pas bloquer l'affichage : on renvoie null pour elle.
    console.error("[storage] createSignedUrls :", error.message);
    return map;
  }
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) map.set(item.path, item.signedUrl);
  }
  return map;
}
