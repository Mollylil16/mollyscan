import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { generatePrintToken, hashPrintToken } from "@/server/crypto";
import { admin } from "@/server/db";
import { env } from "@/server/env";
import { assertSameOrigin, dbError, handle, json, parseWith, readJson } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({
  expiresInHours: z.number().int().min(1).max(168).optional(),
});

// POST /api/events/:id/print-links -> { url: string; expiresAt: string }
// Le jeton n'est renvoyé qu'ici ; seule son empreinte SHA-256 est stockée.
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  // corps facultatif
  const hasBody = Number(req.headers.get("content-length") ?? "0") > 0 || !!req.headers.get("content-type");
  let input: z.infer<typeof schema>;
  if (hasBody) {
    input = await readJson(req, schema);
  } else {
    assertSameOrigin(req);
    input = parseWith(schema, {});
  }

  const token = generatePrintToken();
  const expiresAt = new Date(Date.now() + (input.expiresInHours ?? 72) * 3600_000).toISOString();
  const { error } = await admin()
    .from("print_links")
    .insert({ event_id: event.id, token_hash: hashPrintToken(token), expires_at: expiresAt });
  if (error) dbError("print_links:create", error);

  return json({ url: `${env.appUrl()}/print/${token}`, expiresAt }, { status: 201 });
});
