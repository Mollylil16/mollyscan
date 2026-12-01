import type { NextRequest } from "next/server";
import { z } from "zod";
import { forbidden, handle, json, readJson } from "@/server/http";
import { sellTicket } from "@/server/scanner";
import { requireScanner } from "@/server/scanner-session";

const schema = z
  .object({
    ticketTypeId: z.uuid(),
    buyerName: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .optional()
      .transform((v) => v || null),
    buyerPhone: z.string().trim().min(6).max(32).regex(/^[+\d\s().-]+$/, "Numéro de téléphone invalide."),
    paymentMethod: z.enum(["wave", "cash"]),
    paymentRef: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .optional()
      .transform((v) => v || null),
    // un double envoi du même formulaire renvoie la même vente
    idempotencyKey: z.uuid().optional(),
  })
  .refine((v) => v.paymentMethod !== "wave" || !!v.paymentRef, {
    path: ["paymentRef"],
    message: "Référence Wave requise.",
  });

// POST /api/scanner/sell -> SellResponseDTO  (403 si pas de droit de revente)
export const POST = handle(async (req: NextRequest) => {
  const { scanner, event } = await requireScanner();
  if (!scanner.can_resell || !event.allow_resale) throw forbidden("Revente non autorisée pour cet accès.", "resale_forbidden");
  const input = await readJson(req, schema);
  return json(await sellTicket(scanner, event, input), { status: 201 });
});
