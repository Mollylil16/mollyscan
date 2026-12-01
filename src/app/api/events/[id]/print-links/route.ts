import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireEventOwner } from "@/server/auth";
import { generatePrintToken, hashPrintToken } from "@/server/crypto";
import { admin } from "@/server/db";
import { env } from "@/server/env";
import { assertSameOrigin, dbError, handle, json, parseWith, readJson } from "@/server/http";
import { getPrintInfo } from "@/server/print";
import {
  listPrintLinks,
  maxDownloadsFor,
  PRINT_LINK_COLUMNS,
  PRINT_LINK_MAX_HOURS,
  printLinkExpiry,
  toPrintLinkDTO,
  type PrintLinkRow,
} from "@/server/print-link";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({
  expiresInHours: z.number().int().min(1).max(PRINT_LINK_MAX_HOURS).optional(),
});

// GET /api/events/:id/print-links -> { items: PrintLinkDTO[] }
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  return json({ items: await listPrintLinks(event.id) });
});

// POST /api/events/:id/print-links -> { url: string; expiresAt: string; link: PrintLinkDTO }
// Le jeton n'est renvoyé qu'ici ; seule son empreinte SHA-256 est stockée.
// Expiration : défaut 24 h, max 72 h, plafonnée au début de l'événement (400 s'il a commencé).
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { event } = await requireEventOwner(id);
  const hasBody = Number(req.headers.get("content-length") ?? "0") > 0 || !!req.headers.get("content-type");
  let input: z.infer<typeof schema>;
  if (hasBody) {
    input = await readJson(req, schema);
  } else {
    assertSameOrigin(req);
    input = parseWith(schema, {});
  }

  const expiresAt = printLinkExpiry(event.starts_at, input.expiresInHours).toISOString();
  const info = await getPrintInfo(event.id);
  const token = generatePrintToken();
  const { data, error } = await admin()
    .from("print_links")
    .insert({
      event_id: event.id,
      token_hash: hashPrintToken(token),
      expires_at: expiresAt,
      max_downloads: maxDownloadsFor(info.parts.length),
    })
    .select(PRINT_LINK_COLUMNS)
    .single<PrintLinkRow>();
  if (error) dbError("print_links:create", error);

  return json({ url: `${env.appUrl()}/print/${token}`, expiresAt, link: toPrintLinkDTO(data) }, { status: 201 });
});
