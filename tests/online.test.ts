import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => {
  process.env.TICKET_SIGNING_SECRET = "test-ticket-secret-0123456789abcdef";
  process.env.NEXT_PUBLIC_APP_URL = "https://mollyscan.test/";
});

const { orderToken, isOrderToken, ticketQrPayload, hashPrintToken } = await import("@/server/crypto");
const { effectiveStatus, normalizeOrderInput, orderUrl } = await import("@/server/orders");
const { createEventSchema } = await import("@/server/events");
const { ORDER_TTL_HOURS } = await import("@/lib/format");

const ID = "3f2b8a7c-1d4e-4f5a-9b6c-7d8e9f0a1b2c";

describe("jeton de commande", () => {
  it("est déterministe, 43 caractères base64url, propre à la commande", () => {
    const t = orderToken(ID);
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isOrderToken(t)).toBe(true);
    expect(orderToken(ID)).toBe(t);
    expect(orderToken("4f2b8a7c-1d4e-4f5a-9b6c-7d8e9f0a1b2c")).not.toBe(t);
    expect(orderToken(ID, "autre-secret")).not.toBe(t);
    expect(hashPrintToken(t)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ne se confond pas avec une signature de QR (séparation de domaine)", () => {
    expect(ticketQrPayload(ID, "K7P9Q2XMAB")).not.toContain(orderToken(ID).slice(0, 16));
  });

  it("donne l'URL publique /commande/:token", () => {
    expect(orderUrl(ID)).toBe(`https://mollyscan.test/commande/${orderToken(ID)}`);
  });
});

describe("commande en ligne", () => {
  const base = { ticketTypeId: ID, quantity: 2, buyerName: "  Awa   Kouassi ", buyerPhone: "07 12 34 56 78", waveRef: "t-abc 123.x" };

  it("normalise réf. Wave (comme la revente), téléphone (225) et nom", () => {
    expect(normalizeOrderInput(base)).toEqual({ waveRef: "TABC123X", phone: "2250712345678", buyerName: "Awa Kouassi" });
    expect(normalizeOrderInput({ ...base, buyerPhone: "+221 77 123 45 67" }).phone).toBe("221771234567");
  });

  it("refuse une réf. Wave ou un numéro invalides", () => {
    expect(() => normalizeOrderInput({ ...base, waveRef: "ab" })).toThrow(/Référence Wave/);
    expect(() => normalizeOrderInput({ ...base, buyerPhone: "12" })).toThrow(/WhatsApp/);
  });

  it("une commande en attente expire après ORDER_TTL_HOURS", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const fresh = new Date(now - (ORDER_TTL_HOURS * 3600_000 - 1000)).toISOString();
    const old = new Date(now - ORDER_TTL_HOURS * 3600_000).toISOString();
    expect(effectiveStatus("pending", fresh, now)).toBe("pending");
    expect(effectiveStatus("pending", old, now)).toBe("expired");
    expect(effectiveStatus("confirmed", old, now)).toBe("confirmed");
  });

  it("quota en ligne : invitation interdite, borné à 0..5000", () => {
    const ev = {
      name: "Soirée",
      venue: "Abidjan",
      startsAt: "2027-01-01T20:00:00Z",
      allowResale: false,
      ticketTypes: [{ name: "Std", kind: "paid", price: 5000, quantity: 10, onlineQuantity: 50 }],
    };
    expect(createEventSchema.safeParse(ev).success).toBe(true);
    const invite = { ...ev, ticketTypes: [{ name: "Inv", kind: "invite", price: null, quantity: 5, onlineQuantity: 3 }] };
    expect(createEventSchema.safeParse(invite).success).toBe(false);
    const tooMany = { ...ev, ticketTypes: [{ ...ev.ticketTypes[0], onlineQuantity: 5001 }] };
    expect(createEventSchema.safeParse(tooMany).success).toBe(false);
  });
});
