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

/**
 * Lecture paginée. PostgREST plafonne le nombre de lignes par réponse (max-rows du projet, 1000 par
 * défaut, possiblement moins) : une page plus courte que demandée ne prouve donc PAS la fin des données.
 * On avance du nombre de lignes réellement reçues et on ne s'arrête que sur une page vide
 * (ou quand `limit` lignes ont été lues).
 */
export async function fetchAll<T>(
  context: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>,
  opts: { pageSize?: number; start?: number; limit?: number } = {},
): Promise<T[]> {
  const pageSize = opts.pageSize ?? 1000;
  const limit = opts.limit ?? Number.POSITIVE_INFINITY;
  const out: T[] = [];
  let from = opts.start ?? 0;
  while (out.length < limit) {
    const want = Math.min(pageSize, limit - out.length);
    const { data, error } = await page(from, from + want - 1);
    if (error) dbError(context, error);
    const rows = data ?? [];
    if (!rows.length) break;
    out.push(...rows);
    from += rows.length;
  }
  return out;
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
