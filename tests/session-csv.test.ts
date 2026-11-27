import { SignJWT } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => {
  process.env.SCANNER_SESSION_SECRET = "test-session-secret-0123456789abcdef0123456789";
});

const { signScannerToken, verifyScannerToken } = await import("@/server/scanner-session");
const { csvCell, toCsv } = await import("@/server/csv");

const claims = { sid: "11111111-1111-4111-8111-111111111111", eid: "22222222-2222-4222-8222-222222222222", rs: true };

describe("session scanneur", () => {
  it("signe et vérifie un jeton", async () => {
    const token = await signScannerToken(claims);
    expect(await verifyScannerToken(token)).toEqual(claims);
  });

  it("rejette un jeton altéré, signé avec un autre secret, expiré ou en alg none", async () => {
    const token = await signScannerToken(claims);
    const [h, p, s] = token.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ ...claims, eid: "autre" })).toString("base64url");
    expect(await verifyScannerToken(`${h}.${forgedPayload}.${s}`)).toBeNull();
    expect(await verifyScannerToken(`${h}.${p}.${s.slice(0, -2)}xx`)).toBeNull();

    const otherKey = new TextEncoder().encode("un-autre-secret-de-test-suffisamment-long");
    const foreign = await new SignJWT({ ...claims })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("mollyscan")
      .setAudience("scanner")
      .setExpirationTime("1h")
      .sign(otherKey);
    expect(await verifyScannerToken(foreign)).toBeNull();

    const key = new TextEncoder().encode(process.env.SCANNER_SESSION_SECRET);
    const expired = await new SignJWT({ ...claims })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("mollyscan")
      .setAudience("scanner")
      .setIssuedAt(Math.floor(Date.now() / 1000) - 20 * 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(key);
    expect(await verifyScannerToken(expired)).toBeNull();

    const none = `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${p}.`;
    expect(await verifyScannerToken(none)).toBeNull();
    expect(await verifyScannerToken("n'importe quoi")).toBeNull();
  });
});

describe("CSV Excel FR", () => {
  it("BOM, séparateur ;, CRLF, échappement", () => {
    const csv = toCsv(["N° de série", "Acheteur"], [[1, 'Awa "la reine"; Ndiaye'], [2, null]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toBe('﻿N° de série;Acheteur\r\n1;"Awa ""la reine""; Ndiaye"\r\n2;\r\n');
  });

  it("neutralise les formules", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+221 77")).toBe("'+221 77");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-5)).toBe("-5"); // les nombres restent des nombres
  });
});
