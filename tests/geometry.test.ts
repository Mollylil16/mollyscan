import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { A4_MM, MM_TO_PT, TICKET_H, ticketGeometry } from "@/lib/ticket-layout";
import { renderTicketsPdf, type PdfTicket } from "@/server/pdf";
import { makePng } from "./helpers";

const mmOf = (px: number) => (px / 1920) * 160;

describe("ticketGeometry", () => {
  it("sans créa : gabarit standard 1920×1080, inchangé", () => {
    const g = ticketGeometry(null);
    expect(g).toMatchObject({ w: 1920, h: TICKET_H, compact: false, printMm: { w: 160, h: 90 } });
    expect(g.badge).not.toBeNull();
  });

  it("hauteur = 1440 / ratio, bornée à [480, 1080]", () => {
    expect(ticketGeometry(3).h).toBe(480);
    expect(ticketGeometry(16 / 9).h).toBe(810);
    expect(ticketGeometry(6).h).toBe(480); // très large : borne basse
    expect(ticketGeometry(1).h).toBe(1080); // carré : borne haute, gabarit complet
    expect(ticketGeometry(1).compact).toBe(false);
  });

  it("talon compact : tout tient dans la hauteur, QR ≥ 25 mm imprimé", () => {
    for (const aspect of [1.4, 1.78, 2, 2.5, 3, 4, 10]) {
      const g = ticketGeometry(aspect);
      expect(mmOf(g.qr.size)).toBeGreaterThanOrEqual(25);
      expect(g.qr.y + g.qr.size).toBeLessThan(g.h);
      expect(g.codeUnderQr.y).toBeLessThanOrEqual(g.h - 20);
      if (g.meta) expect(g.meta.y).toBeLessThanOrEqual(g.h - 20);
      if (g.footer) expect(g.footer.y).toBeLessThanOrEqual(g.h);
    }
  });
});

describe("PDF avec créas par catégorie", () => {
  const ticket = (i: number, bgKey?: string): PdfTicket & { bgKey?: string } => ({
    code: `K7P9Q2XM${String(i).padStart(2, "0")}`.slice(0, 10),
    serial: i + 1,
    typeName: bgKey ? "PASS 5 000 F" : "Standard",
    kind: "paid",
    price: 5000,
    color: "#FF5C8A",
    qrPayload: `MS1.K7P9Q2XMAB.AbCdEfGh_-0123${i % 10}5`,
    bgKey,
  });
  const event = { name: "Soirée Été", venue: "Abidjan", startsAt: "2027-01-01T20:00:00Z" };

  it("3:1 : 6 tickets par A4 ; single : page à la taille du ticket ; chaque fond intégré une fois", async () => {
    const bytes = await renderTicketsPdf({
      event,
      layout: "a4",
      background: makePng(1920, 1080),
      typeBackgrounds: { bleu: { bytes: makePng(1920, 480), aspect: 3 }, rouge: { bytes: makePng(1920, 480), aspect: 3 } },
      tickets: Array.from({ length: 12 }, (_, i) => ticket(i, i % 2 ? "bleu" : "rouge")),
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(A4_MM.h * MM_TO_PT, 1);
    const images = doc.context.enumerateIndirectObjects().filter(([, o]) => o.toString().includes("/Subtype /Image"));
    expect(images).toHaveLength(3); // événement + 2 créas, une seule fois chacune

    const single = await PDFDocument.load(
      await renderTicketsPdf({
        event,
        layout: "single",
        background: null,
        typeBackgrounds: { bleu: { bytes: makePng(1920, 480), aspect: 3 } },
        tickets: [ticket(1, "bleu"), ticket(2)],
      }),
    );
    expect(single.getPage(0).getHeight()).toBeCloseTo(40 * MM_TO_PT, 1); // 480 px = 40 mm
    expect(single.getPage(1).getHeight()).toBeCloseTo(90 * MM_TO_PT, 1);
  });

  it("mélange standard + créa : empilement selon la hauteur réelle", async () => {
    // 3 standards (90 mm) puis 2 créas (40 mm) : 3×90+2×8 = 286 mm → page 1 pleine, les créas en page 2
    const doc = await PDFDocument.load(
      await renderTicketsPdf({
        event,
        layout: "a4",
        background: null,
        typeBackgrounds: { bleu: { bytes: makePng(1920, 480), aspect: 3 } },
        tickets: [ticket(0), ticket(1), ticket(2), ticket(3, "bleu"), ticket(4, "bleu")],
      }),
    );
    expect(doc.getPageCount()).toBe(2);
  });
});
