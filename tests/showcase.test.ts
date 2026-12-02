import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const { whenWindow, normalizeLinks, encodeCursor, decodeCursor, displayName } = await import("@/server/showcase");

const iso = (d: Date | null) => d?.toISOString() ?? null;

describe("filtre « quand »", () => {
  it("week-end : vendredi 18 h → lundi 0 h (Abidjan = UTC), depuis n'importe quel jour", () => {
    // mercredi 2 déc. 2026
    expect(whenWindow("weekend", new Date("2026-12-02T10:00:00Z"))).toEqual({
      from: new Date("2026-12-04T18:00:00Z"),
      to: new Date("2026-12-07T00:00:00Z"),
    });
    // vendredi soir, samedi et dimanche : le week-end en cours
    for (const now of ["2026-12-04T20:00:00Z", "2026-12-05T09:00:00Z", "2026-12-06T23:30:00Z"]) {
      const w = whenWindow("weekend", new Date(now));
      expect([iso(w.from), iso(w.to)]).toEqual(["2026-12-04T18:00:00.000Z", "2026-12-07T00:00:00.000Z"]);
    }
    // lundi : le suivant (passage de mois)
    expect(iso(whenWindow("weekend", new Date("2026-12-28T08:00:00Z")).to)).toBe("2027-01-04T00:00:00.000Z");
  });

  it("mois : 30 jours ; tout : aucune borne", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    expect(whenWindow("month", now)).toEqual({ from: null, to: new Date("2027-01-01T10:00:00Z") });
    expect(whenWindow("all", now)).toEqual({ from: null, to: null });
  });
});

describe("liens du profil", () => {
  it("ajoute https:// au besoin, garde les URL http(s), WhatsApp en chiffres (225)", () => {
    expect(
      normalizeLinks({
        facebook: "facebook.com/structure",
        instagram: "https://instagram.com/structure",
        website: "http://exemple.ci",
        whatsapp: "07 05 01 95 09",
        tiktok: "  ",
      }),
    ).toEqual({
      facebook: "https://facebook.com/structure",
      instagram: "https://instagram.com/structure",
      website: "http://exemple.ci/",
      whatsapp: "2250705019509",
    });
  });

  it("refuse les schémas dangereux et les valeurs invalides", () => {
    expect(() => normalizeLinks({ website: "javascript:alert(1)" })).toThrow(/http/);
    expect(() => normalizeLinks({ facebook: "data:text/html,x" })).toThrow();
    expect(() => normalizeLinks({ instagram: "pas un lien" })).toThrow();
    expect(() => normalizeLinks({ whatsapp: "12" })).toThrow(/WhatsApp/);
  });
});

describe("curseur et nom affiché", () => {
  it("curseur aller-retour, rejet des curseurs forgés", () => {
    const c = encodeCursor("2026-12-05T20:00:00+00:00", "3f2b8a7c-1d4e-4f5a-9b6c-7d8e9f0a1b2c");
    expect(decodeCursor(c)).toEqual({ startsAt: "2026-12-05T20:00:00+00:00", id: "3f2b8a7c-1d4e-4f5a-9b6c-7d8e9f0a1b2c" });
    expect(decodeCursor("n'importe-quoi")).toBeNull();
    expect(decodeCursor(Buffer.from("x|'; drop table").toString("base64url"))).toBeNull();
  });

  it("nom public, sinon structure, sinon nom complet", () => {
    expect(displayName({ public_name: "Molly Events", org_name: "SARL M", full_name: "Awa" })).toBe("Molly Events");
    expect(displayName({ public_name: null, org_name: "SARL M", full_name: "Awa" })).toBe("SARL M");
    expect(displayName({ public_name: " ", org_name: null, full_name: "Awa" })).toBe("Awa");
  });
});
