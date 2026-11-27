import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.TICKET_SIGNING_SECRET = "test-ticket-secret-0123456789abcdef";
  process.env.ACCESS_CODE_PEPPER = "test-pepper-0123456789abcdef";
});

const crypto = await import("@/server/crypto");
const {
  CROCKFORD_ALPHABET,
  formatAccessCode,
  generateAccessCode,
  generatePrintToken,
  generateTicketCode,
  generateTicketCodes,
  hashAccessCode,
  hashPrintToken,
  isPrintToken,
  isTicketCode,
  normalizeAccessCode,
  parseScanPayload,
  signTicket,
  ticketQrPayload,
  verifyTicketSignature,
} = crypto;

const EVENT_A = "6f1c2b9e-7d4a-4c1e-9a61-2f3b5c7d9e01";
const EVENT_B = "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";

describe("codes ticket", () => {
  it("génère 10 caractères Crockford", () => {
    for (let i = 0; i < 500; i++) {
      const code = generateTicketCode();
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
      expect(isTicketCode(code)).toBe(true);
    }
  });

  it("n'utilise jamais I, L, O, U", () => {
    const all = Array.from({ length: 2000 }, generateTicketCode).join("");
    expect(all).not.toMatch(/[ILOU]/);
  });

  it("répartit uniformément les symboles (pas de biais grossier)", () => {
    const counts = new Map<string, number>();
    const sample = Array.from({ length: 3200 }, generateTicketCode).join(""); // 32 000 symboles
    for (const ch of sample) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect(counts.size).toBe(32);
    for (const ch of CROCKFORD_ALPHABET) {
      const n = counts.get(ch) ?? 0;
      // espérance 1000, écart type ≈ 31 : ±25 % est très large
      expect(n).toBeGreaterThan(750);
      expect(n).toBeLessThan(1250);
    }
  });

  it("génère des lots sans doublon", () => {
    const codes = generateTicketCodes(5000);
    expect(codes).toHaveLength(5000);
    expect(new Set(codes).size).toBe(5000);
  });
});

describe("signature QR", () => {
  it("produit MS1.{code}.{sig16} et se vérifie", () => {
    const code = generateTicketCode();
    const payload = ticketQrPayload(EVENT_A, code);
    expect(payload).toMatch(/^MS1\.[0-9A-HJKMNP-TV-Z]{10}\.[A-Za-z0-9_-]{16}$/);
    const parsed = parseScanPayload(payload);
    expect(parsed).toEqual({ kind: "qr", code, sig: payload.split(".")[2] });
    expect(verifyTicketSignature(EVENT_A, code, payload.split(".")[2])).toBe(true);
  });

  it("est déterministe et dépend de l'événement et du secret", () => {
    const code = "K7P9Q2XMAB";
    expect(signTicket(EVENT_A, code)).toBe(signTicket(EVENT_A, code));
    expect(signTicket(EVENT_A, code)).not.toBe(signTicket(EVENT_B, code));
    expect(signTicket(EVENT_A, code, "autre-secret")).not.toBe(signTicket(EVENT_A, code));
  });

  it("rejette les QR falsifiés", () => {
    const code = "K7P9Q2XMAB";
    const sig = signTicket(EVENT_A, code);
    // autre événement
    expect(verifyTicketSignature(EVENT_B, code, sig)).toBe(false);
    // code modifié, signature conservée
    expect(verifyTicketSignature(EVENT_A, "K7P9Q2XMAC", sig)).toBe(false);
    // signature altérée d'un caractère
    const flipped = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
    expect(verifyTicketSignature(EVENT_A, code, flipped)).toBe(false);
    // longueur incorrecte / caractères hors base64url
    expect(verifyTicketSignature(EVENT_A, code, sig.slice(0, 15))).toBe(false);
    expect(verifyTicketSignature(EVENT_A, code, `${sig}A`)).toBe(false);
    expect(verifyTicketSignature(EVENT_A, code, "!!!!!!!!!!!!!!!!")).toBe(false);
    // signée avec un autre secret
    expect(verifyTicketSignature(EVENT_A, code, signTicket(EVENT_A, code, "secret-pirate"))).toBe(false);
  });
});

describe("parseScanPayload", () => {
  it("accepte un code saisi à la main (casse, espaces, tirets, O/0, I/1, L/1)", () => {
    expect(parseScanPayload("K7P9Q2XMAB")).toEqual({ kind: "manual", code: "K7P9Q2XMAB" });
    expect(parseScanPayload("  k7p9q-2xmab ")).toEqual({ kind: "manual", code: "K7P9Q2XMAB" });
    expect(parseScanPayload("K7P9 Q2XM AB")).toEqual({ kind: "manual", code: "K7P9Q2XMAB" });
    expect(parseScanPayload("O1IL0ABCDE")).toEqual({ kind: "manual", code: "01110ABCDE" });
  });

  it("rejette les formes invalides", () => {
    expect(parseScanPayload("")).toBeNull();
    expect(parseScanPayload("ABC")).toBeNull();
    expect(parseScanPayload("K7P9Q2XMABX")).toBeNull(); // 11 caractères
    expect(parseScanPayload("K7P9Q2XMAU")).toBeNull(); // U exclu
    expect(parseScanPayload("MS1.K7P9Q2XMAB")).toBeNull();
    expect(parseScanPayload("MS1.K7P9Q2XMAB.court")).toBeNull();
    expect(parseScanPayload("MS1.K7P9Q2XMAB.AAAAAAAAAAAAAAAA.extra")).toBeNull();
    expect(parseScanPayload("https://exemple.com/?x=1")).toBeNull();
    expect(parseScanPayload("x".repeat(600))).toBeNull();
  });

  it("normalise le code d'un QR mais conserve la signature telle quelle", () => {
    const parsed = parseScanPayload("ms1.k7p9q2xmab.AbCdEfGh_-012345");
    expect(parsed).toEqual({ kind: "qr", code: "K7P9Q2XMAB", sig: "AbCdEfGh_-012345" });
  });
});

describe("codes d'accès scanneur", () => {
  it("génère 8 caractères et s'affiche en XXXX-XXXX", () => {
    const code = generateAccessCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(formatAccessCode(code)).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  it("normalise la saisie et produit le même HMAC", () => {
    const code = "AB12CD34";
    expect(normalizeAccessCode("ab12-cd34")).toBe(code);
    expect(normalizeAccessCode(" AB12 CD34 ")).toBe(code);
    expect(normalizeAccessCode("abI2-cdE4")).toBe("AB12CDE4");
    expect(normalizeAccessCode("AB12-CD3")).toBeNull();
    expect(hashAccessCode(normalizeAccessCode("ab12-cd34")!)).toBe(hashAccessCode(code));
    expect(hashAccessCode(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashAccessCode(code)).not.toBe(hashAccessCode(code, "autre-poivre"));
  });
});

describe("jetons imprimeur", () => {
  it("32 octets base64url, haché en SHA-256", () => {
    const token = generatePrintToken();
    expect(isPrintToken(token)).toBe(true);
    expect(token).toHaveLength(43);
    expect(hashPrintToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPrintToken(token)).not.toBe(hashPrintToken(generatePrintToken()));
    expect(isPrintToken("../../etc/passwd")).toBe(false);
  });
});
