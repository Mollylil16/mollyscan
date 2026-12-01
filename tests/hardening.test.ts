import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const { ipBucket } = await import("@/server/http");
const { normalizeWaveRef } = await import("@/server/scanner");
const { initials } = await import("@/server/public-ticket");
const { printLinkExpiry, maxDownloadsFor, PRINT_LINK_MAX_HOURS } = await import("@/server/print-link");
const { parsePart } = await import("@/server/print");
const { MAX_PRINT_DOWNLOADS } = await import("@/lib/format");

describe("ipBucket (limitation de débit)", () => {
  it("garde l'IPv4 telle quelle, retire le port, démappe ::ffff:", () => {
    expect(ipBucket("41.202.10.7")).toBe("41.202.10.7");
    expect(ipBucket("41.202.10.7:51234")).toBe("41.202.10.7");
    expect(ipBucket("::ffff:41.202.10.7")).toBe("41.202.10.7");
  });

  it("regroupe l'IPv6 par /64", () => {
    expect(ipBucket("2001:db8:85a3:0042:1000:8a2e:0370:7334")).toBe("2001:db8:85a3:42::/64");
    expect(ipBucket("2001:DB8:85A3:42:ffff:ffff:ffff:1")).toBe("2001:db8:85a3:42::/64");
    expect(ipBucket("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(ipBucket("[2001:db8:1:2::abcd]")).toBe("2001:db8:1:2::/64");
    expect(ipBucket("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    // deux appareils du même abonné → même seau
    expect(ipBucket("2c0f:f5c0:440:1a::10")).toBe(ipBucket("2c0f:f5c0:440:1a:dead:beef:0:1"));
  });

  it("laisse passer une forme inattendue sans planter", () => {
    expect(ipBucket("unknown")).toBe("unknown");
    expect(ipBucket("1:2:3")).toBe("1:2:3");
  });
});

describe("référence Wave", () => {
  it("normalise majuscules et séparateurs", () => {
    expect(normalizeWaveRef("t-abc 123.x_9")).toBe("TABC123X9");
    expect(normalizeWaveRef("TABC123X9")).toBe("TABC123X9");
    expect(normalizeWaveRef("  e2e-wave-1764000000000 ")).toBe("E2EWAVE1764000000000");
  });

  it("refuse les formats invalides", () => {
    expect(normalizeWaveRef("ab1")).toBeNull(); // < 4
    expect(normalizeWaveRef("x".repeat(41))).toBeNull(); // > 40
    expect(normalizeWaveRef("REF/123")).toBeNull();
    expect(normalizeWaveRef("RÉF123")).toBeNull();
    expect(normalizeWaveRef("--- ...")).toBeNull();
  });
});

describe("ticket public", () => {
  it("réduit le nom aux initiales", () => {
    expect(initials("Awa Ndiaye")).toBe("A. N.");
    expect(initials("  élodie   kouassi  yao  bamba ")).toBe("É. K. Y.");
    expect(initials("[E2E] Client cash")).toBe("C. C.");
    expect(initials("")).toBeNull();
    expect(initials(null)).toBeNull();
    expect(initials("123 456")).toBeNull();
  });
});

describe("lien imprimeur", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");

  it("expire après 24 h par défaut, 72 h au plus, jamais après le début", () => {
    const far = "2027-01-01T20:00:00Z";
    expect(printLinkExpiry(far, undefined, now).toISOString()).toBe("2026-12-02T10:00:00.000Z");
    expect(printLinkExpiry(far, 999, now).getTime() - now).toBe(PRINT_LINK_MAX_HOURS * 3600_000);
    expect(printLinkExpiry("2026-12-01T18:00:00Z", 48, now).toISOString()).toBe("2026-12-01T18:00:00.000Z");
  });

  it("refuse si l'événement a commencé", () => {
    expect(() => printLinkExpiry("2026-12-01T09:59:00Z", 24, now)).toThrowError(/commencé/);
  });

  it("quota global = MAX_PRINT_DOWNLOADS × parties", () => {
    expect(maxDownloadsFor(0)).toBe(MAX_PRINT_DOWNLOADS);
    expect(maxDownloadsFor(1)).toBe(MAX_PRINT_DOWNLOADS);
    expect(maxDownloadsFor(13)).toBe(13 * MAX_PRINT_DOWNLOADS);
  });

  it("valide le numéro de partie", () => {
    expect(parsePart(undefined)).toBe(1);
    expect(parsePart("")).toBe(1);
    expect(parsePart("3")).toBe(3);
    expect(() => parsePart("0")).toThrow();
    expect(() => parsePart("-1")).toThrow();
    expect(() => parsePart("1e3")).toThrow();
  });
});
