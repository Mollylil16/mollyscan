"use client";

import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

let client: ReturnType<typeof createSupabaseBrowserClient> | null = null;

/** Client Supabase navigateur unique (session organisateur, Storage). */
export function supabase() {
  if (!client) client = createSupabaseBrowserClient();
  return client;
}

/** Traduit les erreurs Supabase Auth en messages qui disent quoi faire. */
export function authErrorMessage(e: { message?: string; code?: string; status?: number } | null | undefined): string {
  const msg = (e?.message ?? "").toLowerCase();
  const code = e?.code ?? "";
  if (code === "invalid_credentials" || msg.includes("invalid login credentials")) return "E-mail ou mot de passe incorrect.";
  if (code === "email_not_confirmed" || msg.includes("email not confirmed"))
    return "Votre e-mail n'est pas encore confirmé. Ouvrez le lien reçu par e-mail, ou renvoyez-le ci-dessous.";
  if (code === "user_already_exists" || msg.includes("already registered")) return "Un compte existe déjà avec cet e-mail. Connectez-vous.";
  if (code === "weak_password" || msg.includes("password should")) return "Mot de passe trop faible : au moins 8 caractères, avec lettres et chiffres.";
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || e?.status === 429 || msg.includes("rate limit"))
    return "Trop de tentatives. Patientez une minute puis réessayez.";
  if (code === "email_address_invalid" || msg.includes("invalid email")) return "Cette adresse e-mail n'est pas valide.";
  if (msg.includes("failed to fetch") || msg.includes("network")) return "Pas de connexion. Vérifiez votre réseau et réessayez.";
  return "Une erreur est survenue. Réessayez dans un instant.";
}

/** N'accepte que des chemins internes pour les redirections après connexion. */
export function safeNext(next: string | null | undefined, fallback = "/tableau-de-bord"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
