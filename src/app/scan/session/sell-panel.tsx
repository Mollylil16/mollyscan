"use client";

import { useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import { Banknote, CircleCheckBig, Copy, Plus, Wallet } from "lucide-react";
import type { PublicTicketDTO, ScannerSessionDTO, SellInput, SellResponseDTO } from "@/types/contracts";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import { loadRemoteImage } from "@/lib/client/ticket-canvas";
import { copyText } from "@/lib/client/share";
import { DEFAULT_WAVE_NUMBER, formatFCFA, formatLocalPhone, normalizePhone, waveAmountLink } from "@/lib/format";
import QRCode from "qrcode";
import { uuid } from "@/lib/client/ids";
import { Button, ButtonLink } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Segmented } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { WhatsAppIcon } from "@/components/brand";
import { TicketCanvas } from "@/components/ticket/ticket-canvas";
import { creaOf } from "@/components/event-wizard/creative-picker";

type Sellable = ScannerSessionDTO["sellableTypes"][number];

function SoldTicketPreview({ code, bgUrl }: { code: string; bgUrl: string | null }) {
  const [ticket, setTicket] = useState<PublicTicketDTO | null>(null);
  const [bg, setBg] = useState<Awaited<ReturnType<typeof loadRemoteImage>> | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    api<PublicTicketDTO>(`/api/tickets/${encodeURIComponent(code)}`)
      .then((t) => {
        if (!alive) return;
        setTicket(t);
        const url = creaOf(t).ticketBgUrl || bgUrl;
        if (url) loadRemoteImage(url).then((b) => alive && setBg(b)).catch(() => alive && setBg(null));
        else setBg(null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code, bgUrl]);

  if (!ticket) return <div className="skeleton aspect-[16/9] w-full rounded-2xl" aria-hidden />;
  return (
    <TicketCanvas
      bg={bg}
      bgAspect={creaOf(ticket).bgAspect ?? null}
      scale={0.5}
      label={`Ticket ${ticket.typeName} numéro ${ticket.serial}`}
      eventName={ticket.event.name}
      startsAt={ticket.event.startsAt}
      venue={ticket.event.venue}
      typeName={ticket.typeName}
      color={ticket.color}
      price={ticket.price}
      kind={ticket.kind}
      serial={ticket.serial}
      code={ticket.code}
      qrPayload={ticket.qrPayload}
    />
  );
}

export function SellPanel({
  session,
  onSold,
  onExpired,
}: {
  session: ScannerSessionDTO;
  onSold: () => void;
  /** 401 / 403 : accès révoqué ou session expirée */
  onExpired: () => void;
}) {
  const toast = useToast();
  const types = session.sellableTypes;
  const [typeId, setTypeId] = useState<string>(types.find((t) => t.remaining !== 0)?.id ?? types[0]?.id ?? "");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [method, setMethod] = useState<"wave" | "cash">("wave");
  const [ref, setRef] = useState("");
  const [errors, setErrors] = useState<{ phone?: string; ref?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);
  const [sold, setSold] = useState<(SellResponseDTO & { price: number; typeName: string }) | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // une clé par formulaire : tout nouvel essai (réseau coupé, double appui) renvoie la MÊME vente
  const [idemKey, setIdemKey] = useState(() => uuid());
  const wave = session.event.waveNumber || DEFAULT_WAVE_NUMBER;
  const payLink = session.event.wavePayLink ?? null;
  const formRef = useRef<HTMLFormElement>(null);

  const selected: Sellable | undefined = types.find((t) => t.id === typeId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const er: typeof errors = {};
    const digits = normalizePhone(phone);
    if (phone.replace(/\D/g, "").length < 8) er.phone = "Numéro WhatsApp de l'acheteur requis (ex. 07 00 00 00 00).";
    if (method === "wave" && ref.trim().length < 3) er.ref = "Saisissez la référence de la transaction Wave.";
    if (!selected) er.form = "Choisissez une catégorie.";
    setErrors(er);
    if (Object.keys(er).length) return;
    setLoading(true);
    try {
      const body: SellInput = {
        ticketTypeId: typeId,
        buyerName: name.trim() || null,
        buyerPhone: digits,
        paymentMethod: method,
        paymentRef: method === "wave" ? ref.trim() : null,
        idempotencyKey: idemKey,
      };
      const res = await api<SellResponseDTO>("/api/scanner/sell", { body, timeoutMs: 20000 });
      setSold({ ...res, price: selected!.price, typeName: selected!.name });
      onSold();
      requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start" }));
    } catch (err) {
      let msg = errorMessage(err);
      if (err instanceof ApiClientError) {
        if (err.status === 401 || err.status === 403) return onExpired();
        if (err.status === 409) msg = err.message || "Plus de tickets disponibles dans cette catégorie.";
        else if (err.isNetwork || err.status >= 500)
          msg = "Résultat incertain : réessayez, la vente ne sera pas comptée deux fois.";
      }
      setErrors({ form: msg });
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setIdemKey(uuid());
    setSold(null);
    setName("");
    setPhone("");
    setRef("");
    setErrors({});
  }

  if (sold) {
    return (
      <div ref={topRef} className="mx-auto w-full max-w-lg px-4 pb-8 pt-6">
        <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-center">
          <CircleCheckBig className="mx-auto size-14 text-ok" aria-hidden />
          <h2 className="mt-3 font-display text-2xl font-bold">Vente enregistrée</h2>
          <p className="mt-1 text-muted">
            {sold.typeName} · {formatFCFA(sold.price)} · N° {String(sold.ticket.serial).padStart(4, "0")}
          </p>
        </m.div>
        <ButtonLink href={sold.whatsappUrl} external variant="whatsapp" size="xl" block className="mt-6">
          <WhatsAppIcon className="size-6" />
          Envoyer sur WhatsApp
        </ButtonLink>
        <div className="mt-6 w-full">
          <SoldTicketPreview code={sold.ticket.code} bgUrl={session.event.ticketBgUrl} />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Button
            variant="secondary"
            onClick={async () => {
              const ok = await copyText(sold.ticket.url);
              if (ok) toast.success("Lien du ticket copié.");
              else toast.error("Copie impossible : notez le code " + sold.ticket.code);
            }}
          >
            <Copy className="size-4" aria-hidden />
            Copier le lien
          </Button>
          <Button onClick={reset}>
            <Plus className="size-4" aria-hidden />
            Nouvelle vente
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={submit} className="mx-auto w-full max-w-lg px-4 pb-8 pt-4" noValidate>
      {payLink && selected ? (
        <div className="ring-signature rounded-3xl p-4 text-center">
          <p className="text-sm font-medium text-muted">Faites scanner ce QR par le client avec Wave :</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular">{formatFCFA(selected.price)}</p>
          <canvas
            key={waveAmountLink(payLink, selected.price)}
            ref={(c) => {
              if (c) void QRCode.toCanvas(c, waveAmountLink(payLink, selected.price), { errorCorrectionLevel: "M", margin: 2, width: 560 });
            }}
            role="img"
            aria-label={`QR de paiement Wave de ${formatFCFA(selected.price)}`}
            className="mx-auto mt-3 aspect-square w-full max-w-[240px] rounded-2xl bg-white"
          />
          <ButtonLink href={waveAmountLink(payLink, selected.price)} external variant="secondary" className="mt-3">
            Ouvrir le lien Wave
          </ButtonLink>
        </div>
      ) : (
      <div className="ring-signature rounded-3xl p-4 text-center">
        <p className="text-sm font-medium text-muted">Faire payer sur Wave :</p>
        <p className="mt-1 font-mono text-[32px] font-bold leading-none tracking-wider tabular">{formatLocalPhone(wave)}</p>
        <Button
          variant="ghost"
          className="mt-2"
          onClick={async () => ((await copyText(wave)) ? toast.success("Numéro Wave copié.") : toast.error("Copie impossible."))}
        >
          <Copy className="size-4" aria-hidden />
          Copier le numéro
        </Button>
      </div>
      )}
      <h2 className="mt-6 font-display text-xl font-bold">Vendre un ticket</h2>
      <fieldset className="mt-4">
        <legend className="text-sm font-medium">Catégorie</legend>
        <div className="mt-2 grid gap-2">
          {types.map((t) => {
            const soldOut = t.remaining === 0;
            const on = t.id === typeId;
            return (
              <label
                key={t.id}
                className={cn(
                  "flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-3 transition-colors",
                  on ? "border-accent bg-surface-2" : "border-line bg-surface",
                  soldOut && "cursor-not-allowed opacity-50",
                )}
              >
                <input type="radio" name="type" value={t.id} checked={on} disabled={soldOut} onChange={() => setTypeId(t.id)} className="sr-only" />
                <span className="size-4 shrink-0 rounded-full ring-1 ring-inset ring-black/20" style={{ background: t.color }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{t.name}</span>
                  <span className="block text-sm text-muted">
                    {soldOut ? "Épuisé" : t.remaining === null ? "Disponible" : `${t.remaining} restant${t.remaining > 1 ? "s" : ""}`}
                  </span>
                </span>
                <span className="font-display text-lg font-bold tabular">{formatFCFA(t.price)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-5 flex flex-col gap-4">
        <TextField
          label="Téléphone WhatsApp de l'acheteur"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="07 00 00 00 00"
          hint="Indicatif +225 ajouté si vous l'omettez."
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={errors.phone}
        />
        <TextField label="Nom de l'acheteur" optional autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <div>
          <p className="mb-1.5 text-sm font-medium">Paiement</p>
          <Segmented
            label="Moyen de paiement"
            value={method}
            onChange={setMethod}
            options={[
              { value: "wave", label: <><Wallet className="size-4" aria-hidden /> Wave</> },
              { value: "cash", label: <><Banknote className="size-4" aria-hidden /> Espèces</> },
            ]}
          />
        </div>
        {method === "wave" && (
          <TextField
            label="Référence Wave"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="Ex. T_8H2K…"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            error={errors.ref}
            hint="Visible dans le reçu Wave de l'acheteur."
          />
        )}
      </div>

      {errors.form && (
        <p role="alert" className="mt-5 rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
          {errors.form}
        </p>
      )}

      <Button type="submit" size="xl" block className="mt-6" loading={loading} disabled={!selected}>
        {selected ? `Valider la vente · ${formatFCFA(selected.price)}` : "Choisissez une catégorie"}
      </Button>
      <p className="mt-3 text-center text-sm text-subtle">Validez seulement après avoir reçu le paiement.</p>
    </form>
  );
}
