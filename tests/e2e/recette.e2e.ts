/**
 * Recette de bout en bout MollyScan, contre l'API HTTP réelle (serveur Next local) et la base
 * Supabase réelle. Toutes les données créées sont identifiables (`e2e+<horodatage>@mollyscan.test`,
 * événements « [E2E] … ») et supprimées en fin d'exécution (et en début, si une exécution
 * précédente a été interrompue).
 *
 * Authentification organisateur : client `@supabase/ssr` avec pot à cookies en mémoire
 * (voir `OrganizerSession`), donc les mêmes cookies que le navigateur.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import {
  APP_URL,
  E2E_RUN,
  OrganizerSession,
  ScannerSession,
  deleteTestUser,
  http,
  listTestUsers,
  purgeTestData,
  serviceClient,
} from "./support";

const svc = serviceClient();
const PASSWORD = `E2e-${E2E_RUN}-mdp!`;
const orgA = new OrganizerSession(`e2e+${E2E_RUN}-a@mollyscan.test`, PASSWORD);
const orgB = new OrganizerSession(`e2e+${E2E_RUN}-b@mollyscan.test`, PASSWORD);

// IP fictives (TEST-NET-2) : isolent la limitation de débit de cette exécution.
const ipNum = Number(E2E_RUN) % 200;
const IP_SCAN = `198.51.100.${ipNum + 1}`;
const IP_BRUTE = `198.51.100.${ipNum + 2}`;

interface Ticket {
  id: string;
  code: string;
  serial: number;
  ticket_type_id: string;
  status: string;
  origin: string;
}

const s = {
  eventA: "",
  eventB: "",
  types: {} as Record<string, string>, // nom → id
  tickets: [] as Ticket[],
  ticketsB: [] as Ticket[],
  printToken: "",
  scannerA: new ScannerSession(IP_SCAN),
  scannerB: new ScannerSession(IP_SCAN),
  scannerAId: "",
  scannerBId: "",
  // compteurs attendus pour les statistiques
  scanRows: 0,
  okScans: 0,
  scansByA: 0,
  soldCodes: [] as string[],
  voidedCode: "",
  /** codes déjà consommés (utilisés ou annulés) */
  spent: new Set<string>(),
};

const posterPng = () =>
  sharp({ create: { width: 1080, height: 1080, channels: 3, background: { r: 124, g: 92, b: 255 } } })
    .png()
    .toBuffer();
const ticketBgJpeg = () =>
  sharp({ create: { width: 1080, height: 1920, channels: 3, background: { r: 20, g: 16, b: 40 } } })
    .jpeg({ quality: 80 })
    .toBuffer();

async function pageCount(bytes: Uint8Array) {
  return (await PDFDocument.load(bytes)).getPageCount();
}

async function createEvent(org: OrganizerSession, name: string, types: unknown[], extra: object = {}) {
  return http("/api/events", {
    cookie: org.cookieHeader(),
    json: {
      name,
      venue: "Salle de recette",
      startsAt: "2027-03-14T20:00:00Z",
      description: "Événement de recette automatique — à supprimer.",
      allowResale: true,
      resaleLimit: 2,
      ticketTypes: types,
      ...extra,
    },
  });
}

async function attachAndGenerate(org: OrganizerSession, eventId: string) {
  const posterPath = `${org.userId}/${eventId}/poster.png`;
  const bgPath = `${org.userId}/${eventId}/ticket-bg.jpg`;
  const up1 = await org.supabase.storage.from("posters").upload(posterPath, await posterPng(), { contentType: "image/png" });
  const up2 = await org.supabase.storage.from("posters").upload(bgPath, await ticketBgJpeg(), { contentType: "image/jpeg" });
  return { posterPath, bgPath, up1, up2 };
}

async function loadTickets(org: OrganizerSession, eventId: string): Promise<Ticket[]> {
  // lecture avec la session de l'organisateur (RLS tickets_select_own)
  const { data, error } = await org.supabase
    .from("tickets")
    .select("id, code, serial, ticket_type_id, status, origin")
    .eq("event_id", eventId)
    .order("serial");
  if (error) throw new Error(error.message);
  return data as Ticket[];
}

async function qrOf(code: string): Promise<string> {
  const res = await http(`/api/tickets/${code}`);
  expect(res.status).toBe(200);
  return res.body.qrPayload;
}

/** Scan par le scanneur A, avec comptage des lignes `scans` attendues. */
async function scanA(payload: string) {
  const res = await s.scannerA.call("/api/scanner/scan", { payload });
  if (res.status === 200) {
    s.scanRows++;
    s.scansByA++;
    if (res.body.result === "ok") {
      s.okScans++;
      s.spent.add(res.body.ticket.code);
    }
  }
  return res;
}

beforeAll(async () => {
  // reste d'une exécution interrompue
  await purgeTestData(svc);
});

afterAll(async () => {
  for (const org of [orgA, orgB]) if (org.userId) await deleteTestUser(svc, org.userId);
  await purgeTestData(svc, [IP_SCAN, IP_BRUTE]);
});

describe.sequential("Recette MollyScan", () => {
  it("1. inscription organisateur → ligne organizers créée par le déclencheur", async () => {
    await orgA.signUp({ full_name: "[E2E] Awa Recette", phone: "+221770000001", org_name: "[E2E] Structure A" });
    await orgB.signUp({ full_name: "[E2E] Bineta Recette", phone: "+221770000002", org_name: "[E2E] Structure B" });
    expect(orgA.cookieHeader()).toMatch(/sb-[a-z0-9]+-auth-token/);

    const { data, error } = await orgA.supabase.from("organizers").select("*").eq("id", orgA.userId).single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      id: orgA.userId,
      full_name: "[E2E] Awa Recette",
      phone: "+221770000001",
      org_name: "[E2E] Structure A",
      email: orgA.email,
    });
  });

  it("2. création d'un événement à 3 catégories (paid ×2 + invite)", async () => {
    const res = await createEvent(orgA, `[E2E] Concert ${E2E_RUN}`, [
      { name: "Standard", kind: "paid", price: 3000, quantity: 5 },
      { name: "VIP", kind: "paid", price: 10000, quantity: 3 },
      { name: "Invité spécial", kind: "invite", price: null, quantity: 2 },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const ev = res.body.event;
    expect(ev).toMatchObject({ status: "draft", allowResale: true, resaleLimit: 2, posterUrl: null });
    expect(ev.ticketTypes.map((t: any) => [t.name, t.kind, t.price, t.quantity, t.sort])).toEqual([
      ["Standard", "paid", 3000, 5, 0],
      ["VIP", "paid", 10000, 3, 1],
      ["Invité spécial", "invite", null, 2, 2],
    ]);
    s.eventA = ev.id;
    for (const t of ev.ticketTypes) s.types[t.name] = t.id;

    // validation : une invitation avec un prix est refusée
    const bad = await createEvent(orgA, "[E2E] Invalide", [{ name: "X", kind: "invite", price: 500, quantity: 1 }]);
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("validation_error");
  });

  it("3. affiche + fond de ticket → génération de 10 tickets, rejouer → 409", async () => {
    const cookie = orgA.cookieHeader();
    const noPoster = await http(`/api/events/${s.eventA}/generate`, { method: "POST", cookie });
    expect(noPoster.status).toBe(400);
    expect(noPoster.body.error.code).toBe("no_poster");

    const { posterPath, bgPath, up1, up2 } = await attachAndGenerate(orgA, s.eventA);
    expect(up1.error, up1.error?.message).toBeNull();
    expect(up2.error, up2.error?.message).toBeNull();

    // la RLS Storage interdit de déposer chez un autre organisateur
    const foreign = await orgB.supabase.storage
      .from("posters")
      .upload(`${orgA.userId}/${s.eventA}/intrus.png`, await posterPng(), { contentType: "image/png" });
    expect(foreign.error).not.toBeNull();

    const outside = await http(`/api/events/${s.eventA}/poster`, {
      cookie,
      json: { posterPath: `${orgB.userId}/x/poster.png`, ticketBgPath: bgPath },
    });
    expect(outside.status).toBe(400);
    expect(outside.body.error.code).toBe("invalid_path");

    const attach = await http(`/api/events/${s.eventA}/poster`, { cookie, json: { posterPath, ticketBgPath: bgPath } });
    expect(attach.status, JSON.stringify(attach.body)).toBe(200);
    expect(attach.body.event.posterUrl).toMatch(/^https:\/\//);
    expect(attach.body.event.ticketBgUrl).toMatch(/^https:\/\//);

    const gen = await http(`/api/events/${s.eventA}/generate`, { method: "POST", cookie });
    expect(gen.status, JSON.stringify(gen.body)).toBe(200);
    expect(gen.body.generated).toBe(10);
    expect(gen.body.event.status).toBe("published");

    s.tickets = await loadTickets(orgA, s.eventA);
    expect(s.tickets).toHaveLength(10);
    expect(s.tickets.map((t) => t.serial)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(s.tickets.map((t) => t.code)).size).toBe(10);
    for (const t of s.tickets) {
      expect(t.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
      expect(t).toMatchObject({ status: "valid", origin: "batch" });
    }
    const perType = (id: string) => s.tickets.filter((t) => t.ticket_type_id === id).length;
    expect([perType(s.types.Standard), perType(s.types.VIP), perType(s.types["Invité spécial"])]).toEqual([5, 3, 2]);

    const again = await http(`/api/events/${s.eventA}/generate`, { method: "POST", cookie });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("already_generated");

    // catégories figées après génération
    const frozen = await http(`/api/events/${s.eventA}`, {
      method: "PATCH",
      cookie,
      json: { ticketTypes: [{ name: "Autre", kind: "paid", price: 1, quantity: 1 }] },
    });
    expect(frozen.status).toBe(409);

    // Événement B (2e organisateur), utilisé pour « autre événement » et l'isolement
    const evB = await createEvent(orgB, `[E2E] Soirée B ${E2E_RUN}`, [{ name: "Unique", kind: "paid", price: 2000, quantity: 2 }]);
    expect(evB.status).toBe(201);
    s.eventB = evB.body.event.id;
    const b = await attachAndGenerate(orgB, s.eventB);
    expect(b.up1.error).toBeNull();
    const attachB = await http(`/api/events/${s.eventB}/poster`, {
      cookie: orgB.cookieHeader(),
      json: { posterPath: b.posterPath, ticketBgPath: b.bgPath },
    });
    expect(attachB.status).toBe(200);
    const genB = await http(`/api/events/${s.eventB}/generate`, { method: "POST", cookie: orgB.cookieHeader() });
    expect(genB.status).toBe(200);
    s.ticketsB = await loadTickets(orgB, s.eventB);
    expect(s.ticketsB).toHaveLength(2);
  });

  it("4. PDF A4 (5 pages) et unitaire (10 pages) ; lien imprimeur sans compte ; jeton bidon refusé", async () => {
    const cookie = orgA.cookieHeader();
    const a4 = await http(`/api/events/${s.eventA}/tickets.pdf?layout=a4`, { cookie });
    expect(a4.status).toBe(200);
    expect(a4.headers.get("content-type")).toBe("application/pdf");
    expect(new TextDecoder().decode(a4.raw.slice(0, 5))).toBe("%PDF-");
    expect(await pageCount(a4.raw)).toBe(5);

    const single = await http(`/api/events/${s.eventA}/tickets.pdf?layout=single`, { cookie });
    expect(single.status).toBe(200);
    expect(await pageCount(single.raw)).toBe(10);

    const vip = await http(`/api/events/${s.eventA}/tickets.pdf?layout=single&type=${s.types.VIP}`, { cookie });
    expect(await pageCount(vip.raw)).toBe(3);

    const link = await http(`/api/events/${s.eventA}/print-links`, { method: "POST", cookie, json: { expiresInHours: 1 } });
    expect(link.status).toBe(201);
    expect(link.body.url.startsWith(`${APP_URL}/print/`)).toBe(true);
    s.printToken = link.body.url.split("/print/")[1];

    const info = await http(`/api/print/${s.printToken}`); // sans cookie
    expect(info.status).toBe(200);
    expect(info.body.totalTickets).toBe(10);
    expect(info.body.byType).toEqual([
      { name: "Standard", count: 5 },
      { name: "VIP", count: 3 },
      { name: "Invité spécial", count: 2 },
    ]);
    const pdf = await http(`/api/print/${s.printToken}/pdf?layout=a4`);
    expect(pdf.status).toBe(200);
    expect(await pageCount(pdf.raw)).toBe(5);

    const bogus = "A".repeat(43);
    expect((await http(`/api/print/${bogus}`)).status).toBe(404);
    expect((await http(`/api/print/${bogus}/pdf`)).status).toBe(404);
    expect((await http(`/api/print/pas-un-jeton/pdf`)).status).toBe(404);
  });

  it("5. scanneur : connexion, /me, ok, déjà utilisé, signature modifiée, autre événement, saisie manuelle, annulé", async () => {
    const cookie = orgA.cookieHeader();
    const created = await http(`/api/events/${s.eventA}/scanners`, { cookie, json: { label: "Portail A", canResell: true } });
    expect(created.status).toBe(201);
    expect(created.body.accessCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    s.scannerAId = created.body.scanner.id;

    // saisie tolérante : minuscules, sans tiret
    const login = await s.scannerA.login(created.body.accessCode.replace("-", "").toLowerCase());
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    expect(s.scannerA.cookie).toMatch(/^ms_scanner=/);
    expect(login.headers.getSetCookie().join(";")).toMatch(/HttpOnly/i);

    const me = await s.scannerA.call("/api/scanner/me");
    expect(me.status).toBe(200);
    expect(me.body.scanner).toMatchObject({ label: "Portail A", canResell: true });
    expect(me.body.event.id).toBe(s.eventA);
    expect(me.body.progress).toEqual({ issued: 10, scanned: 0 });
    expect(me.body.sellableTypes.map((t: any) => [t.name, t.price, t.remaining])).toEqual([
      ["Standard", 3000, 2],
      ["VIP", 10000, 2],
    ]);

    const [t1, t2, t3] = s.tickets;
    const qr1 = await qrOf(t1.code);
    expect(qr1).toMatch(new RegExp(`^MS1\\.${t1.code}\\.[A-Za-z0-9_-]{16}$`));

    const ok = await scanA(qr1);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ result: "ok", ticket: { code: t1.code, serial: 1, typeName: "Standard" } });
    expect(ok.body.progress).toEqual({ issued: 10, scanned: 1 });

    const again = await scanA(qr1);
    expect(again.body.result).toBe("already_used");
    expect(again.body.firstUsedBy).toBe("Portail A");
    expect(again.body.firstUsedAt).toBeTruthy();
    expect(again.body.message).toContain("Portail A");

    // signature modifiée (dernier caractère changé)
    const qr2 = await qrOf(t2.code);
    const forged = qr2.slice(0, -1) + (qr2.endsWith("A") ? "B" : "A");
    const inv = await scanA(forged);
    expect(inv.body.result).toBe("invalid");
    expect(inv.body.ticket).toBeNull();

    // ticket d'un autre événement : QR signé et code saisi
    const qrB = await qrOf(s.ticketsB[0].code);
    expect((await scanA(qrB)).body.result).toBe("wrong_event");
    const manualB = await scanA(s.ticketsB[1].code);
    expect(manualB.body.result).toBe("wrong_event");
    expect(manualB.body.ticket).toBeNull();

    // saisie manuelle : minuscules + confusions O/0 et I/1 (+ tiret)
    const withDigits = s.tickets.slice(1).find((t) => /[01]/.test(t.code) && t.code !== t3.code) ?? t2;
    const typed = withDigits.code.toLowerCase().replace(/0/g, "o").replace(/1/g, "i");
    const manual = await scanA(`${typed.slice(0, 5)}-${typed.slice(5)}`);
    expect(manual.body.result, `saisie « ${typed} »`).toBe("ok");
    expect(manual.body.ticket.code).toBe(withDigits.code);

    // ticket annulé par l'organisateur
    const voidTarget = s.tickets.find((t) => !s.spent.has(t.code))!;
    s.voidedCode = voidTarget.code;
    s.spent.add(voidTarget.code);
    const v = await http(`/api/events/${s.eventA}/tickets/${voidTarget.code}/void`, { method: "POST", cookie });
    expect(v.status).toBe(200);
    expect((await scanA(await qrOf(voidTarget.code))).body.result).toBe("void");
    // annuler un ticket déjà utilisé → 409
    const usedVoid = await http(`/api/events/${s.eventA}/tickets/${t1.code}/void`, { method: "POST", cookie });
    expect(usedVoid.status).toBe(409);
  });

  it("6. concurrence : 10 scans simultanés du même ticket → 1 ok, 9 déjà utilisés", async () => {
    const target = s.tickets.find((t) => !s.spent.has(t.code))!;
    const qr = await qrOf(target.code);
    const results = await Promise.all(Array.from({ length: 10 }, () => scanA(qr)));
    const codes = results.map((r) => r.body.result);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(codes.filter((c) => c === "ok")).toHaveLength(1);
    expect(codes.filter((c) => c === "already_used")).toHaveLength(9);

    const { data } = await svc.from("tickets").select("status").eq("code", target.code).single();
    expect(data?.status).toBe("used");
  });

  it("7. revente : cash + Wave, quota, réf. Wave réutilisée, scanneur sans droit, invitation", async () => {
    const phone = "77 123 45 67";
    const cash = await s.scannerA.call("/api/scanner/sell", {
      ticketTypeId: s.types.Standard,
      buyerName: "[E2E] Client cash",
      buyerPhone: phone,
      paymentMethod: "cash",
    });
    expect(cash.status, JSON.stringify(cash.body)).toBe(201);
    expect(cash.body.ticket).toMatchObject({ serial: 11, typeName: "Standard" });
    expect(cash.body.ticket.url).toBe(`${APP_URL}/t/${cash.body.ticket.code}`);
    expect(cash.body.whatsappUrl.startsWith("https://wa.me/221771234567?text=")).toBe(true);
    const text = decodeURIComponent(cash.body.whatsappUrl.split("?text=")[1]);
    expect(text).toContain(cash.body.ticket.url);
    expect(text).toContain("Standard");
    s.soldCodes.push(cash.body.ticket.code);

    const waveRef = `E2E-WAVE-${E2E_RUN}`;
    const waveBody = {
      ticketTypeId: s.types.VIP,
      buyerName: "[E2E] Client Wave",
      buyerPhone: "+221 78 000 00 01",
      paymentMethod: "wave",
      paymentRef: waveRef,
    };
    const wave = await s.scannerA.call("/api/scanner/sell", waveBody);
    expect(wave.status, JSON.stringify(wave.body)).toBe(201);
    expect(wave.body.ticket).toMatchObject({ serial: 12, typeName: "VIP" });
    expect(wave.body.whatsappUrl.startsWith("https://wa.me/221780000001?text=")).toBe(true);
    s.soldCodes.push(wave.body.ticket.code);

    // rejeu à l'identique (double clic / réseau) : même ticket, pas de doublon
    const replay = await s.scannerA.call("/api/scanner/sell", waveBody);
    expect(replay.status).toBe(201);
    expect(replay.body.ticket.code).toBe(wave.body.ticket.code);

    const third = await s.scannerA.call("/api/scanner/sell", {
      ticketTypeId: s.types.Standard,
      buyerPhone: "771111111",
      paymentMethod: "cash",
    });
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe("resale_limit_reached");

    const reused = await s.scannerA.call("/api/scanner/sell", { ...waveBody, buyerPhone: "+221 78 999 99 99" });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe("payment_ref_used");

    const noRef = await s.scannerA.call("/api/scanner/sell", { ...waveBody, paymentRef: "" });
    expect(noRef.status).toBe(400);

    const invite = await s.scannerA.call("/api/scanner/sell", {
      ticketTypeId: s.types["Invité spécial"],
      buyerPhone: "771111111",
      paymentMethod: "cash",
    });
    expect(invite.status).toBe(400);
    expect(invite.body.error.code).toBe("invalid_type");

    // scanneur sans droit de revente
    const created = await http(`/api/events/${s.eventA}/scanners`, {
      cookie: orgA.cookieHeader(),
      json: { label: "Portail B", canResell: false },
    });
    expect(created.status).toBe(201);
    s.scannerBId = created.body.scanner.id;
    expect((await s.scannerB.login(created.body.accessCode)).status).toBe(200);
    expect((await s.scannerB.call("/api/scanner/me")).body.sellableTypes).toEqual([]);
    const denied = await s.scannerB.call("/api/scanner/sell", {
      ticketTypeId: s.types.Standard,
      buyerPhone: "771111111",
      paymentMethod: "cash",
    });
    expect(denied.status).toBe(403);

    // le ticket vendu est publiquement consultable et scannable
    const pub = await http(`/api/tickets/${cash.body.ticket.code}`);
    expect(pub.body).toMatchObject({ status: "valid", buyerName: "[E2E] Client cash", typeName: "Standard" });
    expect(pub.body).not.toHaveProperty("buyerPhone");
    expect((await scanA(pub.body.qrPayload)).body.result).toBe("ok");

    const me = await s.scannerA.call("/api/scanner/me");
    expect(me.body.sellableTypes[0].remaining).toBe(0);
  });

  it("8. révocation : scanneur désactivé → requête suivante refusée", async () => {
    // Le scanneur B fait d'abord des scans invalides (journalisés) pour tester la pagination plus loin.
    // Paquets de 5 : à 15 requêtes simultanées, le serveur local a perdu sa connexion à Supabase
    // (500 « fetch failed ») — voir rapport de recette.
    const extra = 45;
    const BATCH = 5;
    for (let i = 0; i < extra; i += BATCH) {
      const batch = await Promise.all(
        Array.from({ length: Math.min(BATCH, extra - i) }, (_, k) => s.scannerB.call("/api/scanner/scan", { payload: `pas-un-ticket-${i + k}` })),
      );
      for (const r of batch) {
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        expect(r.body.result).toBe("invalid");
        s.scanRows++;
      }
    }

    const off = await http(`/api/events/${s.eventA}/scanners/${s.scannerAId}`, {
      method: "PATCH",
      cookie: orgA.cookieHeader(),
      json: { active: false },
    });
    expect(off.status).toBe(200);
    expect(off.body.scanner.active).toBe(false);

    const me = await s.scannerA.call("/api/scanner/me");
    expect([401, 403]).toContain(me.status);
    const fresh = s.tickets.find((t) => !s.spent.has(t.code))!;
    const scan = await s.scannerA.call("/api/scanner/scan", { payload: fresh.code });
    expect([401, 403]).toContain(scan.status);
    const sell = await s.scannerA.call("/api/scanner/sell", { ticketTypeId: s.types.VIP, buyerPhone: "771111111", paymentMethod: "cash" });
    expect([401, 403]).toContain(sell.status);
    // le code d'accès révoqué ne permet plus de se reconnecter : vérifié via /me ci-dessus ;
    // l'autre scanneur continue de fonctionner
    expect((await s.scannerB.call("/api/scanner/me")).status).toBe(200);
  });

  it("9. statistiques, journal paginé, ventes et export CSV cohérents", async () => {
    const cookie = orgA.cookieHeader();
    const stats = await http(`/api/events/${s.eventA}/stats`, { cookie });
    expect(stats.status).toBe(200);
    const st = stats.body;
    expect(st.totalIssued).toBe(12);
    expect(st.totalScanned).toBe(s.okScans);
    expect(s.okScans).toBe(4);
    expect(st.totalVoided).toBe(1);
    expect(st.resaleCount).toBe(2);
    expect(st.resaleRevenue).toEqual({ wave: 10000, cash: 3000, total: 13000 });
    const byType = Object.fromEntries(st.byType.map((t: any) => [t.name, [t.issued, t.resold]]));
    expect(byType).toEqual({ Standard: [6, 1], VIP: [4, 1], "Invité spécial": [2, 0] });
    expect(st.byType.reduce((n: number, t: any) => n + t.scanned, 0)).toBe(4);
    expect(st.entriesTimeline.reduce((n: number, b: any) => n + b.count, 0)).toBe(4);
    const portailA = st.byScanner.find((x: any) => x.label === "Portail A");
    expect(portailA).toMatchObject({ scans: s.scansByA, sales: 2, cash: 3000, wave: 10000 });
    expect(st.byScanner.find((x: any) => x.label === "Portail B")).toMatchObject({ scans: 45, sales: 0 });

    // journal des scans : pagination par curseur (50 par page)
    const ids = new Set<string>();
    let cursor: string | null = "";
    let pages = 0;
    while (cursor !== null) {
      const page: any = await http(`/api/events/${s.eventA}/scans?cursor=${cursor}`, { cookie });
      expect(page.status).toBe(200);
      for (const item of page.body.items) ids.add(item.id);
      cursor = page.body.nextCursor;
      pages++;
      if (pages === 1) expect(page.body.items).toHaveLength(50);
      if (pages > 10) throw new Error("pagination sans fin");
    }
    expect(pages).toBe(2);
    expect(ids.size).toBe(s.scanRows);
    const okOnly = await http(`/api/events/${s.eventA}/scans?result=ok`, { cookie });
    expect(okOnly.body.items).toHaveLength(4);
    expect(okOnly.body.items.every((i: any) => i.result === "ok" && i.ticket && i.scannerLabel === "Portail A")).toBe(true);
    // un scan d'un autre événement ne révèle pas le ticket
    const wrong = await http(`/api/events/${s.eventA}/scans?result=wrong_event`, { cookie });
    expect(wrong.body.items).toHaveLength(2);
    expect(wrong.body.items.every((i: any) => i.ticket === null)).toBe(true);
    expect((await http(`/api/events/${s.eventA}/scans?result=nimporte`, { cookie })).status).toBe(400);

    const sales = await http(`/api/events/${s.eventA}/sales`, { cookie });
    expect(sales.status).toBe(200);
    expect(sales.body.items).toHaveLength(2);
    const byMethod = Object.fromEntries(sales.body.items.map((x: any) => [x.paymentMethod, x]));
    expect(byMethod.cash).toMatchObject({ amount: 3000, typeName: "Standard", scannerLabel: "Portail A", paymentRef: null, buyerPhone: "221771234567" });
    expect(byMethod.wave).toMatchObject({ amount: 10000, typeName: "VIP", paymentRef: `E2E-WAVE-${E2E_RUN}`, buyerPhone: "221780000001" });

    const csv = await http<string>(`/api/events/${s.eventA}/export.csv`, { cookie });
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(csv.headers.get("content-disposition")).toMatch(/attachment; filename="tickets-.*\.csv"/);
    const lines = csv.body.replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(lines).toHaveLength(13); // en-tête + 12 tickets
    expect(lines[0]).toContain("Code");
    const rows = lines.slice(1);
    expect(rows.filter((l) => l.includes("Utilisé"))).toHaveLength(4);
    expect(rows.filter((l) => l.includes("Annulé"))).toHaveLength(1);
    expect(rows.filter((l) => l.includes("Revente"))).toHaveLength(2);
    for (const t of s.tickets) expect(csv.body).toContain(t.code);
  });

  it("10. sécurité : isolement entre organisateurs, routes sans cookie, CSRF, force brute scanneur", async () => {
    const b = orgB.cookieHeader();
    const id = s.eventA;
    const cases: [string, string, unknown?][] = [
      ["GET", `/api/events/${id}`],
      ["PATCH", `/api/events/${id}`, { name: "[E2E] Piraté" }],
      ["GET", `/api/events/${id}/stats`],
      ["GET", `/api/events/${id}/scans`],
      ["GET", `/api/events/${id}/sales`],
      ["GET", `/api/events/${id}/export.csv`],
      ["GET", `/api/events/${id}/tickets.pdf`],
      ["GET", `/api/events/${id}/scanners`],
      ["POST", `/api/events/${id}/scanners`, { label: "Intrus", canResell: true }],
      ["PATCH", `/api/events/${id}/scanners/${s.scannerBId}`, { active: false }],
      ["POST", `/api/events/${id}/print-links`, {}],
      ["POST", `/api/events/${id}/tickets/${s.tickets[9].code}/void`],
      ["POST", `/api/events/${id}/generate`],
    ];
    for (const [method, path, json] of cases) {
      const res = await http(path, { method, cookie: b, json });
      expect(res.status, `${method} ${path} (organisateur B)`).toBe(404);
    }
    const listB = await http("/api/events", { cookie: b });
    expect(listB.body.events.map((e: any) => e.id)).toEqual([s.eventB]);
    // rien n'a été modifié
    const evA = await http(`/api/events/${id}`, { cookie: orgA.cookieHeader() });
    expect(evA.body.event.name).toBe(`[E2E] Concert ${E2E_RUN}`);
    // RLS : B ne lit pas les tickets de A même avec son propre jeton
    expect(await loadTickets(orgB, id)).toEqual([]);

    for (const [method, path, json] of [["GET", "/api/events"], ["POST", "/api/events", {}], ...cases] as [string, string, unknown?][]) {
      const res = await http(path, { method, json });
      expect(res.status, `${method} ${path} (sans cookie)`).toBe(401);
    }
    for (const path of ["/api/scanner/me", "/api/scanner/history"]) expect((await http(path)).status).toBe(401);
    expect((await http("/api/scanner/scan", { json: { payload: s.tickets[9].code } })).status).toBe(401);

    // cookie scanneur falsifié
    expect((await http("/api/scanner/me", { cookie: "ms_scanner=eyJhbGciOiJIUzI1NiJ9.e30.x" })).status).toBe(401);

    // CSRF : écriture depuis une autre origine
    const csrf = await http("/api/events", {
      cookie: orgA.cookieHeader(),
      headers: { origin: "https://site-malveillant.example" },
      json: { name: "[E2E] CSRF" },
    });
    expect(csrf.status).toBe(403);

    // force brute sur le code d'accès scanneur (8 échecs autorisés / 15 min / IP)
    const brute = new ScannerSession(IP_BRUTE);
    const statuses: number[] = [];
    for (let i = 0; i < 9; i++) statuses.push((await brute.login("ZZZZ-ZZZZ")).status);
    expect(statuses.slice(0, 8)).toEqual(Array(8).fill(401));
    expect(statuses[8]).toBe(429);
    const last = await brute.login("ZZZZ-ZZZZ");
    expect(last.headers.get("retry-after")).toBe("900");
  });

  it("11. pages publiques : 200 sans erreur serveur", async () => {
    const paths = ["/", "/connexion", "/inscription", "/scan", `/t/${s.tickets[9].code}`, `/print/${s.printToken}`];
    for (const path of paths) {
      const res = await http<string>(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type"), path).toMatch(/text\/html/);
      expect(res.body, path).not.toMatch(/Internal Server Error|Application error/);
    }
  });
});

describe.sequential("Nettoyage", () => {
  it("ne laisse aucune donnée de test", async () => {
    for (const org of [orgA, orgB]) if (org.userId) await deleteTestUser(svc, org.userId);
    await purgeTestData(svc, [IP_SCAN, IP_BRUTE]);
    expect(await listTestUsers(svc)).toEqual([]);
    const ids = [orgA.userId, orgB.userId].filter(Boolean);
    const [orgs, events, files] = await Promise.all([
      svc.from("organizers").select("id").in("id", ids),
      svc.from("events").select("id").in("id", [s.eventA, s.eventB].filter(Boolean)),
      Promise.all(ids.map((id) => svc.storage.from("posters").list(id))),
    ]);
    expect(orgs.data).toEqual([]);
    expect(events.data).toEqual([]);
    for (const f of files) expect(f.data ?? []).toEqual([]);
    const tickets = await svc.from("tickets").select("id", { count: "exact", head: true }).in("code", s.tickets.map((t) => t.code));
    expect(tickets.count).toBe(0);
    const attempts = await svc.from("login_attempts").select("id", { count: "exact", head: true }).in("ip", [IP_SCAN, IP_BRUTE]);
    expect(attempts.count).toBe(0);
  });
});
