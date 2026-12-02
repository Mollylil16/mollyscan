import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import { handle, json, readJson } from "@/server/http";
import { getProfile, updateProfile } from "@/server/showcase";

const link = z.string().trim().max(300).nullable().optional();

const schema = z.object({
  publicName: z.string().trim().min(2).max(80).nullable().optional(),
  bio: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().max(60).nullable().optional(),
  links: z
    .object({ facebook: link, instagram: link, tiktok: link, whatsapp: link, website: link })
    .strict()
    .optional(),
  logoPath: z
    .string()
    .max(512)
    .regex(/^[A-Za-z0-9_\-./]+\.(png|jpe?g)$/i, "Logo : PNG ou JPEG attendu.")
    .refine((p) => !p.includes("..") && !p.includes("//"), "Chemin de fichier invalide.")
    .nullable()
    .optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/, "Adresse : 3 à 40 caractères, lettres, chiffres et tirets.")
    .optional(),
});

// GET /api/me/profile -> { profile: OrganizerProfileDTO }
export const GET = handle(async () => {
  const { userId } = await requireUser();
  return json({ profile: await getProfile(userId) });
});

// PATCH /api/me/profile -> { profile: OrganizerProfileDTO }  (409 slug_taken)
export const PATCH = handle(async (req: NextRequest) => {
  const { userId } = await requireUser();
  const input = await readJson(req, schema);
  return json({ profile: await updateProfile(userId, input) });
});
