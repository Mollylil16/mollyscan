import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { generateTicketCode, ticketQrPayload } from "@/server/crypto";
import { renderTicketsPdf, toWinAnsi, wrapText, type PdfTicket } from "@/server/pdf";
import { A4_MM, MM_TO_PT, PRINT_TICKET_MM } from "@/lib/ticket-layout";
import { makePng } from "./helpers";

const SECRET = "test-ticket-secret-0123456789abcdef";
const EVENT_ID = "6f1c2b9e-7d4a-4c1e-9a61-2f3b5c7d9e01";
const EVENT = {
  name: "Soirée Été Électro — Édition spéciale du Plateau à Dakar 🎉",
  venue: "Esplanade du Grand Théâtre, Dakar",
  startsAt: "2026-12-13T21:00:00.000Z",
};

function makeTickets(n: number): PdfTicket[] {
  return Array.from({ length: n }, (_, i) => {
    const code = generateTicketCode();
    const invite = i % 5 === 4;
    return {
      code,
      serial: i + 1,
      typeName: invite ? "Invité spécial" : i % 2 ? "VIP Carré Or" : "Standard",
      kind: invite ? "invite" : "paid",
      price: invite ? null : i % 2 ? 25000 : 5000,
      color: invite ? "#D4AF37" : i % 2 ? "#FF5C8A" : "#F2F2F7",
      qrPayload: ticketQrPayload(EVENT_ID, code, SECRET),
    };
  });
}

describe("renderTicketsPdf", () => {
  const background = makePng(1920, 1080);

  it("A4 : 3 tickets paysage par page", async () => {
    const bytes = await renderTicketsPdf({ event: EVENT, tickets: makeTickets(7), background, layout: "a4" });
    expect(Buffer.from(bytes.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(A4_MM.w * MM_TO_PT, 1);
    expect(height).toBeCloseTo(A4_MM.h * MM_TO_PT, 1);
  });

  it("ancien fond portrait 1080×1920 : rendu sans erreur (posé en contain)", async () => {
    const bytes = await renderTicketsPdf({ event: EVENT, tickets: makeTickets(3), background: makePng(1080, 1920), layout: "a4" });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("unitaire : une page 160×90 mm par ticket", async () => {
    const bytes = await renderTicketsPdf({ event: EVENT, tickets: makeTickets(3), background, layout: "single" });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(PRINT_TICKET_MM.w * MM_TO_PT, 1);
    expect(height).toBeCloseTo(PRINT_TICKET_MM.h * MM_TO_PT, 1);
  });

  it("intègre le fond une seule fois quel que soit le nombre de tickets", async () => {
    const one = await renderTicketsPdf({ event: EVENT, tickets: makeTickets(1), background, layout: "a4" });
    const many = await renderTicketsPdf({ event: EVENT, tickets: makeTickets(40), background, layout: "a4" });
    const countImages = async (bytes: Uint8Array) => {
      const doc = await PDFDocument.load(bytes);
      return doc.context
        .enumerateIndirectObjects()
        .filter(([, obj]) => obj.toString().includes("/Subtype /Image")).length;
    };
    expect(await countImages(one)).toBe(1);
    expect(await countImages(many)).toBe(1);
    // 40 tickets ne doivent pas peser 40 fois le fond
    expect(many.length).toBeLessThan(one.length * 3);
  });

  it("fonctionne sans fond ni ticket, et avec un fond illisible", async () => {
    const empty = await renderTicketsPdf({ event: EVENT, tickets: [], background: null, layout: "a4" });
    expect((await PDFDocument.load(empty)).getPageCount()).toBe(1);
    const broken = await renderTicketsPdf({
      event: EVENT,
      tickets: makeTickets(2),
      background: new Uint8Array([1, 2, 3, 4, 5]),
      layout: "single",
    });
    expect((await PDFDocument.load(broken)).getPageCount()).toBe(2);
  });
});

describe("texte", () => {
  it("conserve accents français, N° et point médian ; retire les emoji", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const charset = new Set(font.getCharacterSet());
    expect(toWinAnsi("N° 0042 · ÉTÉ à Thiès — Œuvre « invité »", charset)).toBe("N° 0042 · ÉTÉ à Thiès — Œuvre « invité »");
    expect(toWinAnsi("Fête 🎉 Ziguinchor", charset)).toBe("Fête Ziguinchor");
    expect(toWinAnsi("5 000 FCFA", charset)).toBe("5 000 FCFA");
    expect(toWinAnsi("Ştefan Ţară", charset)).toBe("Stefan Tara");
    // tout ce qui sort de toWinAnsi doit être encodable sans erreur
    expect(() => font.encodeText(toWinAnsi("Soirée N° 1 · Ŵ ✓ 😀", charset))).not.toThrow();
  });

  it("coupe le nom sur 2 lignes maximum avec ellipse", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const lines = wrapText(font, "Un nom d'événement beaucoup trop long pour tenir sur deux lignes du talon", 46, 444, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
    for (const l of lines) expect(font.widthOfTextAtSize(l, 46)).toBeLessThanOrEqual(444);
    expect(wrapText(font, "Court", 46, 444, 2)).toEqual(["Court"]);
  });
});

describe.runIf(process.env.BENCH === "1")("performance", () => {
  /** Fond « photo » JPEG 1920×1080 : bruit flouté (texture d'affiche), qualité 85, comme l'assistant. */
  async function realisticJpeg(w = 1920, h = 1080): Promise<Uint8Array> {
    const { default: sharp } = await import("sharp");
    const raw = Buffer.alloc(w * h * 3);
    let seed = 7;
    for (let i = 0; i < raw.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      raw[i] = (seed >> 16) & 255;
    }
    return new Uint8Array(
      await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).blur(1.2).modulate({ saturation: 1.6 }).jpeg({ quality: 85 }).toBuffer(),
    );
  }

  it("une partie de 800 tickets (PRINT_PART_SIZE) avec fond JPEG réaliste : < 4 Mo et < 15 s", async () => {
    const { PRINT_PART_SIZE } = await import("@/lib/ticket-layout");
    const background = await realisticJpeg();
    const tickets = makeTickets(PRINT_PART_SIZE);
    for (const layout of ["a4", "single"] as const) {
      const t0 = performance.now();
      const bytes = await renderTicketsPdf({ event: EVENT, tickets, background, layout });
      const ms = performance.now() - t0;
      console.log(
        `[bench] ${layout} : ${PRINT_PART_SIZE} tickets en ${Math.round(ms)} ms, ${(bytes.length / 1e6).toFixed(2)} Mo (fond ${(background.length / 1e3).toFixed(0)} ko)`,
      );
      expect(bytes.length).toBeLessThan(4_000_000);
      expect(ms).toBeLessThan(15_000);
    }
  }, 300_000);

  it("800 tickets mêlant fond d'événement et 2 créas 3:1 (chaque fond intégré une fois) : < 4 Mo", async () => {
    const { PRINT_PART_SIZE } = await import("@/lib/ticket-layout");
    const [background, blue, red] = await Promise.all([realisticJpeg(), realisticJpeg(1920, 480), realisticJpeg(1920, 480)]);
    const tickets = makeTickets(PRINT_PART_SIZE).map((t, i) => ({ ...t, bgKey: ["", "bleu", "rouge"][i % 3] || undefined }));
    const typeBackgrounds = { bleu: { bytes: blue, aspect: 3 }, rouge: { bytes: red, aspect: 3 } };
    for (const layout of ["a4", "single"] as const) {
      const t0 = performance.now();
      const bytes = await renderTicketsPdf({ event: EVENT, tickets, background, typeBackgrounds, layout });
      const ms = performance.now() - t0;
      console.log(`[bench] mixte ${layout} : ${PRINT_PART_SIZE} tickets en ${Math.round(ms)} ms, ${(bytes.length / 1e6).toFixed(2)} Mo`);
      expect(bytes.length).toBeLessThan(4_000_000);
      expect(ms).toBeLessThan(15_000);
    }
  }, 300_000);
});
