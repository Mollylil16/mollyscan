/**
 * Recette de bout en bout MollyScan, contre l'API HTTP réelle (serveur Next local) et la base
 * Supabase réelle (migrations 0001 → 0003 appliquées). Toutes les données créées sont identifiables
 * (`e2e+<horodatage>@mollyscan.test`, événements « [E2E] … ») et supprimées en fin d'exécution
 * (et en début, si une exécution précédente a été interrompue).
 *
 * Authentification organisateur : client `@supabase/ssr` avec pot à cookies en mémoire
 * (voir `OrganizerSession`), donc les mêmes cookies que le navigateur.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type {
  EventDTO,
  EventStatsDTO,
  PrintInfoDTO,
  OrderDTO,
  PrintLinkDTO,
  PublicEventDTO,
  PublicOrderDTO,
  PublicTicketDTO,
  SaleDTO,
  ScanLogDTO,
  ScannerDTO,
  ScannerSessionDTO,
  ScanResponseDTO,
  ScanSource,
  SellResponseDTO,
} from "@/types/contracts";
import {
  APP_URL,
  E2E_RUN,
  OrganizerSession,
  ScannerSession,
  deleteTestUser,
  errorCode,
  http,
  listTestUsers,
  purgeTestData,
  qrPayloadFor,
  serviceClient,
  type HttpResult,
} from "./support";

const svc = serviceClient();
const PASSWORD = `E2e-${E2E_RUN}-mdp!`;
const orgA = new OrganizerSession(`e2e+${E2E_RUN}-a@mollyscan.test`, PASSWORD);
const orgB = new OrganizerSession(`e2e+${E2E_RUN}-b@mollyscan.test`, PASSWORD);

// IP fictives (TEST-NET-2) : isolent la limitation de débit de cette exécution.
const ipNum = Number(E2E_RUN) % 200;
const IP_SCAN = `198.51.100.${ipNum + 1}`;
const IP_BRUTE = `198.51.100.${ipNum + 2}`;
const IP_SHOP = `198.51.100.${ipNum + 3}`;

type EventRes = { event: EventDTO };
type CreatedScanner = { scanner: ScannerDTO; accessCode: string };
type PrintLinkRes = { url: string; expiresAt: string; link: PrintLinkDTO };
type PrintTokenInfo = {
  event: { name: string; venue: string; startsAt: string };
  totalTickets: number;
  byType: { name: string; count: number }[];
  parts: PrintInfoDTO["parts"];
  downloadsLeft: number;
};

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
  eventC: "",
  eventD: "",
  deletedEvent: "",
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
  okScans: 0, // hors rejeux
  scansByA: 0,
  manualScans: 0,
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
  return http<EventRes>("/api/events", {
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

async function uploadPoster(org: OrganizerSession, eventId: string) {
  const posterPath = `${org.userId}/${eventId}/poster.png`;
  const bgPath = `${org.userId}/${eventId}/ticket-bg.jpg`;
  const up1 = await org.supabase.storage.from("posters").upload(posterPath, await posterPng(), { contentType: "image/png" });
  const up2 = await org.supabase.storage.from("posters").upload(bgPath, await ticketBgJpeg(), { contentType: "image/jpeg" });
  return { posterPath, bgPath, up1, up2 };
}

/** Affiche + génération, pour les événements secondaires. */
async function publish(org: OrganizerSession, eventId: string) {
  const up = await uploadPoster(org, eventId);
  expect(up.up1.error).toBeNull();
  expect(up.up2.error).toBeNull();
  const attach = await http<EventRes>(`/api/events/${eventId}/poster`, {
    cookie: org.cookieHeader(),
    json: { posterPath: up.posterPath, ticketBgPath: up.bgPath },
  });
  expect(attach.status).toBe(200);
  const gen = await http<EventRes & { generated: number }>(`/api/events/${eventId}/generate`, {
    method: "POST",
    cookie: org.cookieHeader(),
  });
  expect(gen.status, JSON.stringify(gen.body)).toBe(200);
  return gen.body.generated;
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

/** Scan par le scanneur A, avec comptage des lignes `scans` attendues. */
async function scanA(payload: string, opts: { source?: ScanSource; attemptId?: string } = {}) {
  const res = await s.scannerA.call<ScanResponseDTO>("/api/scanner/scan", { payload, ...opts });
  if (res.status === 200) {
    s.scanRows++;
    s.scansByA++;
    if (opts.source === "manual") s.manualScans++;
    if (res.body.result === "ok" && !res.body.replayed) {
      s.okScans++;
      s.spent.add(res.body.ticket!.code);
    }
  }
  return res;
}

function expectError(res: HttpResult<unknown>, status: number, code?: string) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  if (code) expect(errorCode(res)).toBe(code);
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
    await orgA.signUp({ full_name: "[E2E] Awa Recette", phone: "+2250700000001", org_name: "[E2E] Structure A" });
    await orgB.signUp({ full_name: "[E2E] Bineta Recette", phone: "+2250700000002", org_name: "[E2E] Structure B" });
    expect(orgA.cookieHeader()).toMatch(/sb-[a-z0-9]+-auth-token/);

    const { data, error } = await orgA.supabase.from("organizers").select("*").eq("id", orgA.userId).single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      id: orgA.userId,
      full_name: "[E2E] Awa Recette",
      phone: "+2250700000001",
      org_name: "[E2E] Structure A",
      email: orgA.email,
    });
  });

  it("2. création (3 catégories, numéro Wave), idempotence clientRef, suppression d'un brouillon", async () => {
    const clientRef = randomUUID();
    const types = [
      { name: "Standard", kind: "paid", price: 3000, quantity: 5 },
      { name: "VIP", kind: "paid", price: 10000, quantity: 3 },
      { name: "Invité spécial", kind: "invite", price: null, quantity: 2 },
    ];
    const res = await createEvent(orgA, `[E2E] Concert ${E2E_RUN}`, types, { clientRef, waveNumber: "07 05 01 95 09" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const ev = res.body.event;
    expect(ev).toMatchObject({ status: "draft", allowResale: true, resaleLimit: 2, posterUrl: null, waveNumber: "0705019509" });
    expect(ev.ticketTypes.map((t) => [t.name, t.kind, t.price, t.quantity, t.sort])).toEqual([
      ["Standard", "paid", 3000, 5, 0],
      ["VIP", "paid", 10000, 3, 1],
      ["Invité spécial", "invite", null, 2, 2],
    ]);
    s.eventA = ev.id;
    for (const t of ev.ticketTypes) s.types[t.name] = t.id;

    // rejeu (double clic, réseau) : même brouillon, pas de doublon
    const replay = await createEvent(orgA, `[E2E] Concert ${E2E_RUN}`, types, { clientRef, waveNumber: "0705019509" });
    expect(replay.status).toBe(201);
    expect(replay.body.event.id).toBe(s.eventA);
    expect(replay.body.event.ticketTypes).toHaveLength(3);
    const list = await http<{ events: EventDTO[] }>("/api/events", { cookie: orgA.cookieHeader() });
    expect(list.body.events.filter((e) => e.name === `[E2E] Concert ${E2E_RUN}`)).toHaveLength(1);

    // validation : une invitation avec un prix, un numéro Wave trop court
    const bad = await createEvent(orgA, "[E2E] Invalide", [{ name: "X", kind: "invite", price: 500, quantity: 1 }]);
    expectError(bad, 400, "validation_error");
    const badWave = await createEvent(orgA, "[E2E] Invalide", types, { waveNumber: "12 34" });
    expectError(badWave, 400, "validation_error");

    // suppression d'un brouillon : ligne + fichiers Storage
    const draft = await createEvent(orgA, `[E2E] Brouillon ${E2E_RUN}`, [{ name: "U", kind: "paid", price: 500, quantity: 1 }]);
    expect(draft.status).toBe(201);
    s.deletedEvent = draft.body.event.id;
    const up = await uploadPoster(orgA, s.deletedEvent);
    expect(up.up1.error).toBeNull();
    const del = await http<{ ok: true }>(`/api/events/${s.deletedEvent}`, { method: "DELETE", cookie: orgA.cookieHeader() });
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    expect((await http(`/api/events/${s.deletedEvent}`, { cookie: orgA.cookieHeader() })).status).toBe(404);
    const files = await svc.storage.from("posters").list(`${orgA.userId}/${s.deletedEvent}`);
    expect(files.data ?? []).toEqual([]);
  });

  it("3. affiche + fond de ticket → génération de 10 tickets, rejouer → 409, suppression refusée", async () => {
    const cookie = orgA.cookieHeader();
    const noPoster = await http(`/api/events/${s.eventA}/generate`, { method: "POST", cookie });
    expectError(noPoster, 400, "no_poster");

    const { posterPath, bgPath, up1, up2 } = await uploadPoster(orgA, s.eventA);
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
    expectError(outside, 400, "invalid_path");

    const attach = await http<EventRes>(`/api/events/${s.eventA}/poster`, { cookie, json: { posterPath, ticketBgPath: bgPath } });
    expect(attach.status, JSON.stringify(attach.body)).toBe(200);
    expect(attach.body.event.posterUrl).toMatch(/^https:\/\//);
    expect(attach.body.event.ticketBgUrl).toMatch(/^https:\/\//);

    const gen = await http<EventRes & { generated: number }>(`/api/events/${s.eventA}/generate`, { method: "POST", cookie });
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

    expectError(await http(`/api/events/${s.eventA}/generate`, { method: "POST", cookie }), 409, "already_generated");

    // catégories figées après génération
    const frozen = await http(`/api/events/${s.eventA}`, {
      method: "PATCH",
      cookie,
      json: { ticketTypes: [{ name: "Autre", kind: "paid", price: 1, quantity: 1 }] },
    });
    expect(frozen.status).toBe(409);
    // un événement publié ne se supprime pas
    expectError(await http(`/api/events/${s.eventA}`, { method: "DELETE", cookie }), 409, "not_draft");

    // Événement B (2e organisateur), utilisé pour « autre événement » et l'isolement
    const evB = await createEvent(orgB, `[E2E] Soirée B ${E2E_RUN}`, [{ name: "Unique", kind: "paid", price: 2000, quantity: 2 }]);
    expect(evB.status).toBe(201);
    s.eventB = evB.body.event.id;
    expect(await publish(orgB, s.eventB)).toBe(2);
    s.ticketsB = await loadTickets(orgB, s.eventB);
    expect(s.ticketsB).toHaveLength(2);
  });

  it("4. PDF par parties ; lien imprimeur : quota, liste, révocation (410), épuisement (410)", async () => {
    const cookie = orgA.cookieHeader();
    const info = await http<PrintInfoDTO>(`/api/events/${s.eventA}/print-info`, { cookie });
    expect(info.status).toBe(200);
    expect(info.body).toEqual({ totalTickets: 10, partSize: 800, parts: [{ part: 1, fromSerial: 1, toSerial: 10, count: 10 }] });

    const a4 = await http(`/api/events/${s.eventA}/tickets.pdf?layout=a4`, { cookie });
    expect(a4.status).toBe(200);
    expect(a4.headers.get("content-type")).toBe("application/pdf");
    expect(new TextDecoder().decode(a4.raw.slice(0, 5))).toBe("%PDF-");
    expect(await pageCount(a4.raw)).toBe(4); // A4 : 3 tickets paysage par page

    const single = await http(`/api/events/${s.eventA}/tickets.pdf?layout=single&part=1`, { cookie });
    expect(single.status).toBe(200);
    expect(await pageCount(single.raw)).toBe(10);
    expectError(await http(`/api/events/${s.eventA}/tickets.pdf?part=2`, { cookie }), 404, "part_not_found");
    expectError(await http(`/api/events/${s.eventA}/tickets.pdf?part=0`, { cookie }), 400);

    const vip = await http(`/api/events/${s.eventA}/tickets.pdf?layout=single&type=${s.types.VIP}`, { cookie });
    expect(await pageCount(vip.raw)).toBe(3);

    const tooLong = await http(`/api/events/${s.eventA}/print-links`, { method: "POST", cookie, json: { expiresInHours: 100 } });
    expectError(tooLong, 400, "validation_error");

    const link = await http<PrintLinkRes>(`/api/events/${s.eventA}/print-links`, { method: "POST", cookie, json: { expiresInHours: 1 } });
    expect(link.status, JSON.stringify(link.body)).toBe(201);
    expect(link.body.url.startsWith(`${APP_URL}/print/`)).toBe(true);
    expect(link.body.link).toMatchObject({ downloads: 0, maxDownloads: 5, revokedAt: null, lastDownloadAt: null });
    s.printToken = link.body.url.split("/print/")[1];

    const pinfo = await http<PrintTokenInfo>(`/api/print/${s.printToken}`); // sans cookie
    expect(pinfo.status).toBe(200);
    expect(pinfo.body.totalTickets).toBe(10);
    expect(pinfo.body.downloadsLeft).toBe(5);
    expect(pinfo.body.parts).toEqual([{ part: 1, fromSerial: 1, toSerial: 10, count: 10 }]);
    expect(pinfo.body.byType).toEqual([
      { name: "Standard", count: 5 },
      { name: "VIP", count: 3 },
      { name: "Invité spécial", count: 2 },
    ]);
    const pdf = await http(`/api/print/${s.printToken}/pdf?layout=a4&part=1`);
    expect(pdf.status, new TextDecoder().decode(pdf.raw.slice(0, 300))).toBe(200);
    expect(await pageCount(pdf.raw)).toBe(4);
    expect((await http<PrintTokenInfo>(`/api/print/${s.printToken}`)).body.downloadsLeft).toBe(4);
    // une partie inexistante n'est pas décomptée
    expectError(await http(`/api/print/${s.printToken}/pdf?part=9`), 404, "part_not_found");
    expect((await http<PrintTokenInfo>(`/api/print/${s.printToken}`)).body.downloadsLeft).toBe(4);

    const links = await http<{ items: PrintLinkDTO[] }>(`/api/events/${s.eventA}/print-links`, { cookie });
    const mine = links.body.items.find((l) => l.id === link.body.link.id)!;
    expect(mine).toMatchObject({ downloads: 1, maxDownloads: 5, revokedAt: null });
    expect(mine.lastDownloadAt).toBeTruthy();

    // révocation : refus immédiat (410), idempotente
    const revocable = await http<PrintLinkRes>(`/api/events/${s.eventA}/print-links`, { method: "POST", cookie, json: {} });
    const revToken = revocable.body.url.split("/print/")[1];
    expect((await http(`/api/print/${revToken}`)).status).toBe(200);
    const revoke = await http(`/api/events/${s.eventA}/print-links/${revocable.body.link.id}`, { method: "DELETE", cookie });
    expect(revoke.status).toBe(200);
    expect((await http(`/api/events/${s.eventA}/print-links/${revocable.body.link.id}`, { method: "DELETE", cookie })).status).toBe(200);
    expectError(await http(`/api/print/${revToken}`), 410, "print_link_revoked");
    expectError(await http(`/api/print/${revToken}/pdf`), 410, "print_link_revoked");
    const after = await http<{ items: PrintLinkDTO[] }>(`/api/events/${s.eventA}/print-links`, { cookie });
    expect(after.body.items.find((l) => l.id === revocable.body.link.id)!.revokedAt).toBeTruthy();

    // épuisement : 5 téléchargements puis 410
    const limited = await http<PrintLinkRes>(`/api/events/${s.eventA}/print-links`, { method: "POST", cookie });
    expect(limited.status).toBe(201);
    const limToken = limited.body.url.split("/print/")[1];
    for (let i = 0; i < 5; i++) expect((await http(`/api/print/${limToken}/pdf?layout=single`)).status).toBe(200);
    expectError(await http(`/api/print/${limToken}/pdf?layout=single`), 410, "print_link_exhausted");

    const bogus = "A".repeat(43);
    expect((await http(`/api/print/${bogus}`)).status).toBe(404);
    expect((await http(`/api/print/${bogus}/pdf`)).status).toBe(404);
    expect((await http(`/api/print/pas-un-jeton/pdf`)).status).toBe(404);
  });

  it("5. scanneur : connexion, /me, ok, rejeu idempotent, déjà utilisé, falsification, caméra vs saisie, annulé", async () => {
    const cookie = orgA.cookieHeader();
    const created = await http<CreatedScanner>(`/api/events/${s.eventA}/scanners`, {
      cookie,
      json: { label: "Portail A", canResell: true },
    });
    expect(created.status).toBe(201);
    expect(created.body.accessCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    s.scannerAId = created.body.scanner.id;

    // saisie tolérante : minuscules, sans tiret
    const login = await s.scannerA.login(created.body.accessCode.replace("-", "").toLowerCase());
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    expect(s.scannerA.cookie).toMatch(/^ms_scanner=/);
    expect(login.headers.getSetCookie().join(";")).toMatch(/HttpOnly/i);

    const me = await s.scannerA.call<ScannerSessionDTO>("/api/scanner/me");
    expect(me.status).toBe(200);
    expect(me.body.scanner).toMatchObject({ label: "Portail A", canResell: true });
    expect(me.body.event.id).toBe(s.eventA);
    expect(me.body.event.waveNumber).toBe("0705019509");
    expect(me.body.progress).toEqual({ issued: 10, scanned: 0 });
    expect(me.body.sellableTypes.map((t) => [t.name, t.price, t.remaining])).toEqual([
      ["Standard", 3000, 2],
      ["VIP", 10000, 2],
    ]);

    const [t1, t2] = s.tickets;
    // les tickets imprimés n'ont pas de version numérique publique
    expect((await http(`/api/tickets/${t2.code}`)).status).toBe(404);

    const qr1 = qrPayloadFor(s.eventA, t1.code);
    const attempt = randomUUID();
    const ok = await scanA(qr1, { attemptId: attempt });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ result: "ok", ticket: { code: t1.code, serial: 1, typeName: "Standard" } });
    expect(ok.body.replayed ?? false).toBe(false);
    expect(ok.body.progress).toEqual({ issued: 10, scanned: 1 });

    // nouvel essai de la MÊME lecture (réponse perdue) : ok, marqué rejoué, rien de plus consommé
    const replay = await scanA(qr1, { attemptId: attempt });
    expect(replay.body).toMatchObject({ result: "ok", replayed: true, ticket: { code: t1.code } });
    expect(replay.body.progress).toEqual({ issued: 10, scanned: 1 });

    // autre lecture (photocopie) : déjà utilisé, avec ou sans attemptId
    const other = await scanA(qr1, { attemptId: randomUUID() });
    expect(other.body.result).toBe("already_used");
    const again = await scanA(qr1);
    expect(again.body.result).toBe("already_used");
    expect(again.body.firstUsedBy).toBe("Portail A");
    expect(again.body.firstUsedAt).toBeTruthy();
    expect(again.body.message).toContain("Portail A");

    // signature modifiée (dernier caractère changé)
    const qr2 = qrPayloadFor(s.eventA, t2.code);
    const forged = qr2.slice(0, -1) + (qr2.endsWith("A") ? "B" : "A");
    const inv = await scanA(forged);
    expect(inv.body.result).toBe("invalid");
    expect(inv.body.ticket).toBeNull();

    // caméra : un code nu (QR fabriqué) est refusé ; en saisie manuelle il est accepté
    const bareCamera = await scanA(t2.code);
    expect(bareCamera.body.result).toBe("invalid");

    // ticket d'un autre événement : QR signé et code saisi
    expect((await scanA(qrPayloadFor(s.eventB, s.ticketsB[0].code))).body.result).toBe("wrong_event");
    const manualB = await scanA(s.ticketsB[1].code, { source: "manual" });
    expect(manualB.body.result).toBe("wrong_event");
    expect(manualB.body.ticket).toBeNull();

    // saisie manuelle : minuscules + confusions O/0 et I/1 (+ tiret)
    const withDigits = s.tickets.slice(1).find((t) => /[01]/.test(t.code)) ?? t2;
    const typed = withDigits.code.toLowerCase().replace(/0/g, "o").replace(/1/g, "i");
    const manual = await scanA(`${typed.slice(0, 5)}-${typed.slice(5)}`, { source: "manual" });
    expect(manual.body.result, `saisie « ${typed} »`).toBe("ok");
    expect(manual.body.ticket!.code).toBe(withDigits.code);

    // ticket annulé par l'organisateur
    const voidTarget = s.tickets.find((t) => !s.spent.has(t.code))!;
    s.voidedCode = voidTarget.code;
    s.spent.add(voidTarget.code);
    const v = await http(`/api/events/${s.eventA}/tickets/${voidTarget.code}/void`, { method: "POST", cookie });
    expect(v.status).toBe(200);
    expect((await scanA(qrPayloadFor(s.eventA, voidTarget.code))).body.result).toBe("void");
    // annuler un ticket déjà utilisé → 409
    expect((await http(`/api/events/${s.eventA}/tickets/${t1.code}/void`, { method: "POST", cookie })).status).toBe(409);

    // historique du scanneur : la source est renseignée
    const hist = await s.scannerA.call<{ items: ScanLogDTO[] }>("/api/scanner/history?limit=100");
    expect(hist.status).toBe(200);
    expect(hist.body.items).toHaveLength(s.scansByA);
    expect(hist.body.items.filter((i) => i.source === "manual")).toHaveLength(s.manualScans);
    expect(hist.body.items.filter((i) => i.source === "camera")).toHaveLength(s.scansByA - s.manualScans);
  });

  it("6. concurrence : 10 scans simultanés du même ticket → 1 ok, 9 déjà utilisés", async () => {
    const target = s.tickets.find((t) => !s.spent.has(t.code))!;
    const qr = qrPayloadFor(s.eventA, target.code);
    const results = await Promise.all(Array.from({ length: 10 }, () => scanA(qr, { attemptId: randomUUID() })));
    const codes = results.map((r) => r.body.result);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(codes.filter((c) => c === "ok")).toHaveLength(1);
    expect(codes.filter((c) => c === "already_used")).toHaveLength(9);
    expect(results.some((r) => r.body.replayed)).toBe(false);

    const { data } = await svc.from("tickets").select("status").eq("code", target.code).single();
    expect(data?.status).toBe("used");
  });

  it("7. revente : cash idempotent, Wave normalisée, quota, réf. réutilisée, scanneur sans droit, ticket public", async () => {
    const cashKey = randomUUID();
    const cashBody = {
      ticketTypeId: s.types.Standard,
      buyerName: "[E2E] Client cash",
      buyerPhone: "07 12 34 56 78",
      paymentMethod: "cash",
      idempotencyKey: cashKey,
    };
    const cash = await s.scannerA.call<SellResponseDTO>("/api/scanner/sell", cashBody);
    expect(cash.status, JSON.stringify(cash.body)).toBe(201);
    expect(cash.body.ticket).toMatchObject({ serial: 11, typeName: "Standard" });
    expect(cash.body.ticket.url).toBe(`${APP_URL}/t/${cash.body.ticket.code}`);
    expect(cash.body.whatsappUrl.startsWith("https://wa.me/2250712345678?text=")).toBe(true);
    const text = decodeURIComponent(cash.body.whatsappUrl.split("?text=")[1]);
    expect(text).toContain(cash.body.ticket.url);
    expect(text).toContain("Standard");
    expect(text).not.toContain("0705019509"); // le ticket est déjà payé : pas de numéro Wave
    s.soldCodes.push(cash.body.ticket.code);

    // double envoi du formulaire espèces : même vente
    const cashReplay = await s.scannerA.call<SellResponseDTO>("/api/scanner/sell", cashBody);
    expect(cashReplay.status).toBe(201);
    expect(cashReplay.body.ticket.code).toBe(cash.body.ticket.code);

    const waveRef = `E2E-WAVE-${E2E_RUN}`;
    const waveBody = {
      ticketTypeId: s.types.VIP,
      buyerName: "[E2E] Client Wave",
      buyerPhone: "+225 05 00 00 00 01",
      paymentMethod: "wave",
      paymentRef: waveRef,
    };
    const wave = await s.scannerA.call<SellResponseDTO>("/api/scanner/sell", waveBody);
    expect(wave.status, JSON.stringify(wave.body)).toBe(201);
    expect(wave.body.ticket).toMatchObject({ serial: 12, typeName: "VIP" });
    expect(wave.body.whatsappUrl.startsWith("https://wa.me/2250500000001?text=")).toBe(true);
    s.soldCodes.push(wave.body.ticket.code);

    // rejeu à l'identique (sans clé) : même ticket, pas de doublon
    const replay = await s.scannerA.call<SellResponseDTO>("/api/scanner/sell", waveBody);
    expect(replay.status).toBe(201);
    expect(replay.body.ticket.code).toBe(wave.body.ticket.code);

    const third = await s.scannerA.call("/api/scanner/sell", {
      ticketTypeId: s.types.Standard,
      buyerPhone: "0711111111",
      paymentMethod: "cash",
    });
    expectError(third, 409, "resale_limit_reached");

    // même référence écrite autrement (minuscules, espaces, points) pour un autre acheteur : refusée
    const disguised = waveRef.toLowerCase().replace(/-/g, " ").replace("wave", "w.a.v.e");
    const reused = await s.scannerA.call("/api/scanner/sell", { ...waveBody, paymentRef: disguised, buyerPhone: "+225 05 99 99 99 99" });
    expectError(reused, 409, "payment_ref_used");

    expect((await s.scannerA.call("/api/scanner/sell", { ...waveBody, paymentRef: "" })).status).toBe(400);
    expectError(await s.scannerA.call("/api/scanner/sell", { ...waveBody, paymentRef: "ab" }), 400, "invalid_payment_ref");

    const invite = await s.scannerA.call("/api/scanner/sell", {
      ticketTypeId: s.types["Invité spécial"],
      buyerPhone: "0711111111",
      paymentMethod: "cash",
    });
    // le quota est déjà atteint : selon l'ordre des contrôles, invitation refusée ou quota atteint
    expect([400, 409]).toContain(invite.status);

    // scanneur sans droit de revente
    const created = await http<CreatedScanner>(`/api/events/${s.eventA}/scanners`, {
      cookie: orgA.cookieHeader(),
      json: { label: "Portail B", canResell: false },
    });
    expect(created.status).toBe(201);
    s.scannerBId = created.body.scanner.id;
    expect((await s.scannerB.login(created.body.accessCode)).status).toBe(200);
    expect((await s.scannerB.call<ScannerSessionDTO>("/api/scanner/me")).body.sellableTypes).toEqual([]);
    const denied = await s.scannerB.call("/api/scanner/sell", {
      ticketTypeId: s.types.Standard,
      buyerPhone: "0711111111",
      paymentMethod: "cash",
    });
    expect(denied.status).toBe(403);

    // le ticket vendu est consultable (initiales seulement) et scannable
    const pub = await http<PublicTicketDTO>(`/api/tickets/${cash.body.ticket.code}`);
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ status: "valid", buyerName: "C. C.", typeName: "Standard" });
    expect(pub.body).not.toHaveProperty("buyerPhone");
    expect(pub.body.qrPayload).toMatch(/^MS1\./);
    expect((await scanA(pub.body.qrPayload)).body.result).toBe("ok");
    // une fois utilisé : plus de QR à présenter
    const used = await http<PublicTicketDTO>(`/api/tickets/${cash.body.ticket.code}`);
    expect(used.body).toMatchObject({ status: "used", qrPayload: "" });

    const me = await s.scannerA.call<ScannerSessionDTO>("/api/scanner/me");
    expect(me.body.sellableTypes[0].remaining).toBe(0);
  });

  it("8. révocation : scanneur désactivé → requête suivante refusée", async () => {
    // Le scanneur B fait d'abord des scans invalides (journalisés) pour tester la pagination plus loin.
    // Paquets de 5 : à 15 requêtes simultanées, le serveur local a perdu sa connexion à Supabase.
    const extra = 45;
    const BATCH = 5;
    for (let i = 0; i < extra; i += BATCH) {
      const batch = await Promise.all(
        Array.from({ length: Math.min(BATCH, extra - i) }, (_, k) =>
          s.scannerB.call<ScanResponseDTO>("/api/scanner/scan", { payload: `pas-un-ticket-${i + k}` }),
        ),
      );
      for (const r of batch) {
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        expect(r.body.result).toBe("invalid");
        s.scanRows++;
      }
    }

    const off = await http<{ scanner: ScannerDTO }>(`/api/events/${s.eventA}/scanners/${s.scannerAId}`, {
      method: "PATCH",
      cookie: orgA.cookieHeader(),
      json: { active: false },
    });
    expect(off.status).toBe(200);
    expect(off.body.scanner.active).toBe(false);

    const me = await s.scannerA.call("/api/scanner/me");
    expect([401, 403]).toContain(me.status);
    const fresh = s.tickets.find((t) => !s.spent.has(t.code))!;
    const scan = await s.scannerA.call("/api/scanner/scan", { payload: fresh.code, source: "manual" });
    expect([401, 403]).toContain(scan.status);
    const sell = await s.scannerA.call("/api/scanner/sell", { ticketTypeId: s.types.VIP, buyerPhone: "0711111111", paymentMethod: "cash" });
    expect([401, 403]).toContain(sell.status);
    // l'autre scanneur continue de fonctionner
    expect((await s.scannerB.call("/api/scanner/me")).status).toBe(200);
  });

  it("9. statistiques, journal paginé (avec source), ventes, exports CSV, tickets imprimables", async () => {
    const cookie = orgA.cookieHeader();
    const stats = await http<EventStatsDTO>(`/api/events/${s.eventA}/stats`, { cookie });
    expect(stats.status).toBe(200);
    const st = stats.body;
    expect(st.totalIssued).toBe(12);
    expect(s.okScans).toBe(4);
    expect(st.totalScanned).toBe(s.okScans);
    expect(st.totalVoided).toBe(1);
    expect(st.resaleCount).toBe(2);
    expect(st.resaleRevenue).toEqual({ wave: 10000, cash: 3000, total: 13000 });
    const byType = Object.fromEntries(st.byType.map((t) => [t.name, [t.issued, t.resold]]));
    expect(byType).toEqual({ Standard: [6, 1], VIP: [4, 1], "Invité spécial": [2, 0] });
    expect(st.byType.reduce((n, t) => n + t.scanned, 0)).toBe(4);
    // le rejeu n'est pas une nouvelle entrée
    expect(st.entriesTimeline.reduce((n, b) => n + b.count, 0)).toBe(4);
    const portailA = st.byScanner.find((x) => x.label === "Portail A");
    expect(portailA).toMatchObject({ scans: s.scansByA, sales: 2, cash: 3000, wave: 10000 });
    expect(st.byScanner.find((x) => x.label === "Portail B")).toMatchObject({ scans: 45, sales: 0 });

    // journal des scans : pagination par curseur (50 par page)
    const items: ScanLogDTO[] = [];
    let cursor: string | null = "";
    let pages = 0;
    while (cursor !== null) {
      const page: HttpResult<{ items: ScanLogDTO[]; nextCursor: string | null }> = await http(
        `/api/events/${s.eventA}/scans?cursor=${cursor}`,
        { cookie },
      );
      expect(page.status).toBe(200);
      items.push(...page.body.items);
      cursor = page.body.nextCursor;
      pages++;
      if (pages === 1) expect(page.body.items).toHaveLength(50);
      if (pages > 10) throw new Error("pagination sans fin");
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(s.scanRows);
    expect(items.filter((i) => i.source === "manual")).toHaveLength(s.manualScans);
    expect(items.every((i) => i.source === "camera" || i.source === "manual")).toBe(true);
    const okOnly = await http<{ items: ScanLogDTO[] }>(`/api/events/${s.eventA}/scans?result=ok`, { cookie });
    // 4 entrées + 1 rejeu journalisé comme tel
    expect(okOnly.body.items).toHaveLength(5);
    expect(okOnly.body.items.every((i) => i.result === "ok" && i.ticket && i.scannerLabel === "Portail A")).toBe(true);
    // un scan d'un autre événement ne révèle pas le ticket
    const wrong = await http<{ items: ScanLogDTO[] }>(`/api/events/${s.eventA}/scans?result=wrong_event`, { cookie });
    expect(wrong.body.items).toHaveLength(2);
    expect(wrong.body.items.every((i) => i.ticket === null)).toBe(true);
    expect((await http(`/api/events/${s.eventA}/scans?result=nimporte`, { cookie })).status).toBe(400);

    const sales = await http<{ items: SaleDTO[] }>(`/api/events/${s.eventA}/sales`, { cookie });
    expect(sales.status).toBe(200);
    expect(sales.body.items).toHaveLength(2);
    const byMethod = Object.fromEntries(sales.body.items.map((x) => [x.paymentMethod, x]));
    expect(byMethod.cash).toMatchObject({ amount: 3000, typeName: "Standard", scannerLabel: "Portail A", paymentRef: null, buyerPhone: "2250712345678" });
    expect(byMethod.wave).toMatchObject({ amount: 10000, typeName: "VIP", paymentRef: `E2EWAVE${E2E_RUN}`, buyerPhone: "2250500000001" });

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

    const salesCsv = await http<string>(`/api/events/${s.eventA}/sales.csv`, { cookie });
    expect(salesCsv.status).toBe(200);
    expect(salesCsv.headers.get("content-disposition")).toMatch(/attachment; filename="ventes-.*\.csv"/);
    // TextDecoder retire le BOM : on vérifie les octets bruts (EF BB BF)
    expect(Array.from(salesCsv.raw.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const saleLines = salesCsv.body.replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(saleLines).toHaveLength(3);
    expect(saleLines[0].split(";")).toContain("Réf. Wave");
    expect(salesCsv.body).toContain(`E2EWAVE${E2E_RUN}`);
    expect(salesCsv.body).toContain(";[E2E] Client cash;"); // texte simple, non préfixé

    // les tickets utilisés ou annulés ne sont plus imprimables
    const printable = s.tickets.filter((t) => !s.spent.has(t.code)).length;
    const info = await http<PrintInfoDTO>(`/api/events/${s.eventA}/print-info`, { cookie });
    expect(info.body.totalTickets).toBe(printable);
    const a4 = await http(`/api/events/${s.eventA}/tickets.pdf?layout=single`, { cookie });
    expect(await pageCount(a4.raw)).toBe(printable);
  });

  it("10. sécurité : isolement entre organisateurs, routes sans cookie, CSRF, force brute scanneur", async () => {
    const b = orgB.cookieHeader();
    const id = s.eventA;
    const cases: [string, string, unknown?][] = [
      ["GET", `/api/events/${id}`],
      ["PATCH", `/api/events/${id}`, { name: "[E2E] Piraté" }],
      ["DELETE", `/api/events/${id}`],
      ["GET", `/api/events/${id}/stats`],
      ["GET", `/api/events/${id}/scans`],
      ["GET", `/api/events/${id}/sales`],
      ["GET", `/api/events/${id}/sales.csv`],
      ["GET", `/api/events/${id}/export.csv`],
      ["GET", `/api/events/${id}/tickets.pdf`],
      ["GET", `/api/events/${id}/print-info`],
      ["GET", `/api/events/${id}/print-links`],
      ["POST", `/api/events/${id}/print-links`, {}],
      ["DELETE", `/api/events/${id}/print-links/${randomUUID()}`],
      ["GET", `/api/events/${id}/scanners`],
      ["POST", `/api/events/${id}/scanners`, { label: "Intrus", canResell: true }],
      ["PATCH", `/api/events/${id}/scanners/${s.scannerBId}`, { active: false }],
      ["POST", `/api/events/${id}/tickets/${s.tickets[9].code}/void`],
      ["POST", `/api/events/${id}/generate`],
    ];
    for (const [method, path, json] of cases) {
      const res = await http(path, { method, cookie: b, json });
      expect(res.status, `${method} ${path} (organisateur B)`).toBe(404);
    }
    const listB = await http<{ events: EventDTO[] }>("/api/events", { cookie: b });
    expect(listB.body.events.map((e) => e.id)).toEqual([s.eventB]);
    // rien n'a été modifié
    const evA = await http<EventRes>(`/api/events/${id}`, { cookie: orgA.cookieHeader() });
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

    // force brute sur le code d'accès scanneur (20 échecs autorisés / 15 min / IP)
    const brute = new ScannerSession(IP_BRUTE);
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await brute.login("ZZZZ-ZZZZ")).status);
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(401));
    expect(statuses[20]).toBe(429);
    const last = await brute.login("ZZZZ-ZZZZ");
    expect(last.headers.get("retry-after")).toBe("900");
  });

  it("11. pages publiques : 200 sans erreur serveur, en-têtes de sécurité", async () => {
    const paths = ["/", "/connexion", "/inscription", "/scan", `/t/${s.soldCodes[0]}`, `/print/${s.printToken}`];
    for (const path of paths) {
      const res = await http<string>(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type"), path).toMatch(/text\/html/);
      expect(res.body, path).not.toMatch(/Internal Server Error|Application error/);
      expect(res.headers.get("x-frame-options"), path).toBe("DENY");
      expect(res.headers.get("x-content-type-options"), path).toBe("nosniff");
      expect(res.headers.get("content-security-policy-report-only"), path).toContain("frame-ancestors 'none'");
      const referrer = path.startsWith("/t/") || path.startsWith("/print/") ? "no-referrer" : "strict-origin-when-cross-origin";
      expect(res.headers.get("referrer-policy"), path).toBe(referrer);
    }
  });

  it("12. PDF en parties : 801 tickets → 2 parties (800 + 1)", async () => {
    const ev = await createEvent(orgA, `[E2E] Grand format ${E2E_RUN}`, [{ name: "Invité", kind: "invite", price: null, quantity: 801 }]);
    expect(ev.status).toBe(201);
    s.eventC = ev.body.event.id;
    expect(await publish(orgA, s.eventC)).toBe(801);
    const cookie = orgA.cookieHeader();
    const info = await http<PrintInfoDTO>(`/api/events/${s.eventC}/print-info`, { cookie });
    expect(info.body).toEqual({
      totalTickets: 801,
      partSize: 800,
      parts: [
        { part: 1, fromSerial: 1, toSerial: 800, count: 800 },
        { part: 2, fromSerial: 801, toSerial: 801, count: 1 },
      ],
    });
    const part2 = await http(`/api/events/${s.eventC}/tickets.pdf?layout=single&part=2`, { cookie });
    expect(part2.status).toBe(200);
    expect(part2.headers.get("content-disposition")).toContain("partie-2-sur-2");
    expect(await pageCount(part2.raw)).toBe(1);
    expectError(await http(`/api/events/${s.eventC}/tickets.pdf?part=3`, { cookie }), 404, "part_not_found");
    // quota du lien : MAX_PRINT_DOWNLOADS × 2 parties
    const link = await http<PrintLinkRes>(`/api/events/${s.eventC}/print-links`, { method: "POST", cookie });
    expect(link.body.link.maxDownloads).toBe(10);
  });
});

describe.sequential("Vente en ligne", () => {
  it("13. commande → confirmation → billets → scan ok ; quota épuisé ; réf. Wave partagée commande/portail", async () => {
    const cookie = orgA.cookieHeader();
    const shop = { "x-forwarded-for": IP_SHOP };
    const ev = await createEvent(
      orgA,
      `[E2E] En ligne ${E2E_RUN}`,
      [{ name: "Pass", kind: "paid", price: 2000, quantity: 1, onlineQuantity: 2 }],
      { resaleLimit: 5 },
    );
    expect(ev.status, JSON.stringify(ev.body)).toBe(201);
    s.eventD = ev.body.event.id;
    const typeId = ev.body.event.ticketTypes[0].id;
    expect(ev.body.event.ticketTypes[0].onlineQuantity).toBe(2);
    expect(ev.body.event.slug).toMatch(/^e2e-en-ligne-\d+-[a-z0-9]{5}$/);
    const slug = ev.body.event.slug!;

    // fermé tant que la vente n'est pas activée (et impossible avant publication)
    expect((await http(`/api/public/events/${slug}`, { headers: shop })).status).toBe(404);
    expectError(await http(`/api/events/${s.eventD}/online`, { method: "PATCH", cookie, json: { enabled: true, quotas: [] } }), 409, "not_published");
    await publish(orgA, s.eventD);
    const on = await http<EventRes>(`/api/events/${s.eventD}/online`, {
      method: "PATCH",
      cookie,
      json: { enabled: true, quotas: [{ ticketTypeId: typeId, onlineQuantity: 2 }] },
    });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.event.onlineSalesEnabled).toBe(true);

    const pub = await http<PublicEventDTO>(`/api/public/events/${slug}`, { headers: shop });
    expect(pub.status).toBe(200);
    expect(pub.body.waveNumber).toBe("0705019509");
    expect(pub.body.types).toEqual([{ id: typeId, name: "Pass", price: 2000, color: expect.any(String), remaining: 2 }]);

    const phone = `07${E2E_RUN.slice(-8)}`;
    const key = randomUUID();
    const orderBody = { ticketTypeId: typeId, quantity: 2, buyerName: "[E2E] Acheteur en ligne", buyerPhone: phone, waveRef: `e2e-ord-${E2E_RUN}`, idempotencyKey: key };
    const order = await http<{ order: PublicOrderDTO }>(`/api/public/events/${slug}/orders`, { json: orderBody, headers: shop });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    expect(order.body.order).toMatchObject({ status: "pending", quantity: 2, amount: 4000, tickets: [] });
    const token = order.body.order.token;
    // rejeu (double clic) : même commande
    const replay = await http<{ order: PublicOrderDTO }>(`/api/public/events/${slug}/orders`, { json: orderBody, headers: shop });
    expect(replay.body.order.token).toBe(token);

    // quota en ligne réservé par la commande en attente
    const soldOut = await http(`/api/public/events/${slug}/orders`, {
      json: { ...orderBody, quantity: 1, waveRef: `E2E-AUTRE-${E2E_RUN}`, idempotencyKey: randomUUID() },
      headers: shop,
    });
    expectError(soldOut, 409, "sold_out");
    // le quota ne peut pas descendre sous le réservé
    expectError(
      await http(`/api/events/${s.eventD}/online`, { method: "PATCH", cookie, json: { enabled: true, quotas: [{ ticketTypeId: typeId, onlineQuantity: 1 }] } }),
      409,
      "quota_below_sold",
    );

    const pending = await http<{ items: OrderDTO[] }>(`/api/events/${s.eventD}/orders?status=pending`, { cookie });
    expect(pending.body.items).toHaveLength(1);
    const orderId = pending.body.items[0].id;
    expect(pending.body.items[0]).toMatchObject({ waveRef: `E2EORD${E2E_RUN}`, buyerPhone: `225${phone}`, orderUrl: `${APP_URL}/commande/${token}` });
    expect((await http<EventRes>(`/api/events/${s.eventD}`, { cookie })).body.event.pendingOrders).toBe(1);

    const confirm = await http<{ order: OrderDTO; whatsappUrl: string }>(`/api/events/${s.eventD}/orders/${orderId}/confirm`, { method: "POST", cookie });
    expect(confirm.status, JSON.stringify(confirm.body)).toBe(200);
    expect(confirm.body.order.status).toBe("confirmed");
    expect(confirm.body.whatsappUrl.startsWith(`https://wa.me/225${phone}?text=`)).toBe(true);
    expect(decodeURIComponent(confirm.body.whatsappUrl)).toContain(`/commande/${token}`);
    // idempotent, et un rejet après confirmation est refusé
    expect((await http(`/api/events/${s.eventD}/orders/${orderId}/confirm`, { method: "POST", cookie })).status).toBe(200);
    expectError(await http(`/api/events/${s.eventD}/orders/${orderId}/reject`, { method: "POST", cookie }), 409, "already_confirmed");

    const mine = await http<{ order: PublicOrderDTO }>(`/api/public/orders/${token}`, { headers: shop });
    expect(mine.body.order.status).toBe("confirmed");
    expect(mine.body.order.tickets).toHaveLength(2);
    expect(mine.body.order.tickets.map((t) => t.serial)).toEqual([2, 3]); // après le billet imprimé n° 1
    const [first] = mine.body.order.tickets;
    expect(first.qrPayload).toBe(qrPayloadFor(s.eventD, first.code));
    expect((await http(`/api/tickets/${first.code}`)).status).toBe(200);
    expect((await http(`/api/public/orders/${"A".repeat(43)}`, { headers: shop })).status).toBe(404);

    // scan au portail
    const created = await http<CreatedScanner>(`/api/events/${s.eventD}/scanners`, { cookie, json: { label: "Portail D", canResell: true } });
    const scanner = new ScannerSession(IP_SCAN);
    expect((await scanner.login(created.body.accessCode)).status).toBe(200);
    const scan = await scanner.call<ScanResponseDTO>("/api/scanner/scan", { payload: first.qrPayload });
    expect(scan.body).toMatchObject({ result: "ok", ticket: { code: first.code } });
    expect((await http<{ order: PublicOrderDTO }>(`/api/public/orders/${token}`, { headers: shop })).body.order.tickets[0].qrPayload).toBe("");

    // quota en ligne épuisé (2 billets confirmés)
    expectError(
      await http(`/api/public/events/${slug}/orders`, { json: { ...orderBody, quantity: 1, waveRef: `E2E-X-${E2E_RUN}`, idempotencyKey: randomUUID() }, headers: shop }),
      409,
      "sold_out",
    );

    // réf. Wave : déjà utilisée en ligne → refusée au portail ; utilisée au portail → refusée en ligne
    const sameRef = await scanner.call("/api/scanner/sell", {
      ticketTypeId: typeId,
      buyerPhone: "0711111111",
      paymentMethod: "wave",
      paymentRef: `E2E ORD ${E2E_RUN}`.toLowerCase(),
    });
    expectError(sameRef, 409, "payment_ref_used");
    const portalRef = `E2EPORTAIL${E2E_RUN}`;
    const sold = await scanner.call<SellResponseDTO>("/api/scanner/sell", { ticketTypeId: typeId, buyerPhone: "0711111111", paymentMethod: "wave", paymentRef: portalRef });
    expect(sold.status, JSON.stringify(sold.body)).toBe(201);
    const more = await http<EventRes>(`/api/events/${s.eventD}/online`, {
      method: "PATCH",
      cookie,
      json: { enabled: true, quotas: [{ ticketTypeId: typeId, onlineQuantity: 3 }] },
    });
    expect(more.status).toBe(200);
    expectError(
      await http(`/api/public/events/${slug}/orders`, { json: { ...orderBody, quantity: 1, waveRef: portalRef.toLowerCase(), idempotencyKey: randomUUID() }, headers: shop }),
      409,
      "wave_ref_used",
    );

    const stats = await http<EventStatsDTO>(`/api/events/${s.eventD}/stats`, { cookie });
    expect(stats.body.online).toEqual({ count: 2, revenue: 4000, pending: 0 });
    // les billets en ligne ne sont pas imprimés
    expect((await http<PrintInfoDTO>(`/api/events/${s.eventD}/print-info`, { cookie })).body.totalTickets).toBe(1);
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
      svc.from("events").select("id").in("id", [s.eventA, s.eventB, s.eventC, s.eventD, s.deletedEvent].filter(Boolean)),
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
