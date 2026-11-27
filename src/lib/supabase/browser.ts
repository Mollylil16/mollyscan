"use client";

import { createBrowserClient } from "@supabase/ssr";

/** Client Supabase côté navigateur (session organisateur, upload Storage). */
export function createSupabaseBrowserClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
