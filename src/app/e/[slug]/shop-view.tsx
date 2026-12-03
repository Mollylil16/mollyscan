"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, m } from "motion/react";
import { ArrowLeft, CalendarDays, Copy, MapPin, Minus, Plus, ShieldCheck, Wallet } from "lucide-react";
import type { CreateOrderInput, PublicEventDTO, PublicOrderDTO } from "@/types/contracts";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/hooks";
import { uuid } from "@/lib/client/ids";
import { copyText } from "@/lib/client/share";
import { formatEventDate, formatFCFA, formatLocalPhone, normalizePhone, ORDER_TTL_HOURS, waveAmountLink } from "@/lib/format";
import { Logo } from "@/components/brand";
import { Button, ButtonLink } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { OrganizerChip } from "@/components/catalog/event-card";
import { creaOf } from "@/components/event-wizard/creative-picker";
import { useToast } from "@/components/ui/toast";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="force-dark relative flex min-h-dvh flex-col overflow-x-clip bg-bg text-fg">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <header className="relative z-10 flex justify-center px-4 py-3">
        <Logo href={null} />
      </header>
      <main className="relative z-10 mx-auto w-full max-w-xl flex-1 px-4 pb-16">{children}</main>
    </div>
  );
}

export function ShopSkeleton() {
  return (
    <Shell>
      <div aria-busy className="space-y-4">
        <Skeleton className="aspect-[4/3] w-full rounded-3xl" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-40 rounded-3xl" />
      </div>
    </Shell>
  );
}

export function ShopView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const toast = useToast();
  const { data: ev, error, loading, reload } = useApi<PublicEventDTO>(`/api/public/events/${encodeURIComponent(slug)}`);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [step, setStep] = useState<"choose" | "pay">("choose");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [waveRef, setWaveRef] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string; ref?: string; form?: string }>({});
  const [sending, setSending] = useState(false);
  // une clé par commande : un nouvel essai (réseau coupé, double appui) ne crée pas de doublon
  const [idemKey] = useState(() => uuid());

  if (loading && !ev) return <ShopSkeleton />;
  if (!ev) {
    return (
      <Shell>
        <ErrorState
          className="mt-10"
          message={
            error?.status === 404
              ? "La vente en ligne n'est pas ouverte pour cet événement (ou elle est terminée)."
              : (error?.message ?? "Billetterie indisponible.")
          }
          onRetry={error?.status === 404 ? undefined : () => reload()}
        />
      </Shell>
    );
  }

  const available = ev.types.filter((t) => t.remaining > 0);
  const selected = ev.types.find((t) => t.id === typeId && t.remaining > 0) ?? available[0];
  const maxQty = selected ? Math.min(10, selected.remaining) : 1;
  const q = Math.min(qty, maxQty);
  const amount = selected ? selected.price * q : 0;
  const image = ev.posterUrl ?? ev.ticketBgUrl;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const er: typeof errors = {};
    if (name.trim().length < 2) er.name = "Indiquez votre nom complet.";
    if (phone.replace(/\D/g, "").length < 8) er.phone = "Numéro WhatsApp requis, par exemple 07 00 00 00 00.";
    if (waveRef.trim().length < 4) er.ref = "Collez la référence de votre paiement Wave.";
    setErrors(er);
    if (Object.keys(er).length) return;
    setSending(true);
    try {
      const body: CreateOrderInput = {
        ticketTypeId: selected.id,
        quantity: q,
        buyerName: name.trim(),
        buyerPhone: normalizePhone(phone),
        waveRef: waveRef.trim(),
        idempotencyKey: idemKey,
      };
      const { order } = await api<{ order: PublicOrderDTO }>(`/api/public/events/${encodeURIComponent(slug)}/orders`, { body, timeoutMs: 20000 });
      try {
        localStorage.setItem(`ms-order-${slug}`, order.token);
      } catch {
        /* stockage indisponible */
      }
      router.push(`/commande/${order.token}`);
    } catch (err) {
      setSending(false);
      let msg = errorMessage(err);
      if (err instanceof ApiClientError) {
        if (err.isNetwork || err.status >= 500) msg = "Résultat incertain : réessayez, votre commande ne sera pas enregistrée deux fois.";
        else if (err.status === 429) msg = "Trop de tentatives. Patientez quelques minutes avant de réessayer.";
      }
      setErrors({ form: msg });
    }
  }

  return (
    <Shell>
      <AnimatePresence mode="wait" initial={false}>
        {step === "choose" ? (
          <m.div key="choose" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}>
            {image && (
              <div className="overflow-hidden rounded-3xl bg-surface-2 shadow-[var(--shadow-lg)]">
                {/* eslint-disable-next-line @next/next/no-img-element -- URL signée Supabase de courte durée */}
                <img src={image} alt={`Affiche : ${ev.name}`} className="mx-auto max-h-[70dvh] w-full object-contain" />
              </div>
            )}
            <h1 className="mt-6 font-display text-3xl font-extrabold leading-tight tracking-tight">{ev.name}</h1>
            <p className="mt-3 flex items-center gap-2 text-muted">
              <CalendarDays className="size-5 shrink-0" aria-hidden /> {formatEventDate(ev.startsAt)}
            </p>
            <p className="mt-1 flex items-center gap-2 text-muted">
              <MapPin className="size-5 shrink-0" aria-hidden /> {[ev.venue, ev.city].filter(Boolean).join(" · ")}
            </p>
            {ev.organizer && <OrganizerChip o={ev.organizer} className="mt-2" />}
            {ev.description && <p className="mt-4 whitespace-pre-line leading-relaxed text-fg/90">{ev.description}</p>}

            <section className="mt-8" aria-labelledby="billets">
              <h2 id="billets" className="font-display text-xl font-bold">
                Choisissez vos billets
              </h2>
              {ev.types.length === 0 || available.length === 0 ? (
                <p className="mt-4 rounded-2xl bg-surface px-4 py-6 text-center font-semibold">Complet : plus aucun billet en ligne.</p>
              ) : (
                <div className="mt-4 grid gap-2" role="radiogroup" aria-label="Catégorie de billet">
                  {ev.types.map((t) => {
                    const soldOut = t.remaining <= 0;
                    const on = selected?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={soldOut}
                        onClick={() => setTypeId(t.id)}
                        className={cn(
                          "flex min-h-16 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-colors disabled:opacity-50",
                          on ? "border-accent bg-surface-2" : "border-line bg-surface hover:border-line-strong",
                        )}
                      >
                        {creaOf(t).ticketBgUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- URL signée Supabase de courte durée
                          <img src={creaOf(t).ticketBgUrl!} alt="" className="h-12 w-24 shrink-0 rounded-lg object-cover object-left" />
                        ) : (
                          <span className="size-4 shrink-0 rounded-full ring-1 ring-inset ring-black/20" style={{ background: t.color }} aria-hidden />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 block font-semibold leading-tight">{t.name}</span>
                          {soldOut && <span className="block text-sm text-danger">Complet</span>}
                        </span>
                        <span className="font-display text-lg font-bold tabular">{formatFCFA(t.price)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {selected && (
                <>
                  <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-surface px-4 py-3">
                    <span className="font-medium">Nombre de billets</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQty(Math.max(1, q - 1))}
                        disabled={q <= 1}
                        className="inline-flex size-11 items-center justify-center rounded-full border border-line-strong disabled:opacity-40"
                        aria-label="Un billet de moins"
                      >
                        <Minus className="size-5" aria-hidden />
                      </button>
                      <span className="w-8 text-center font-display text-xl font-bold tabular" aria-live="polite">
                        {q}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty(Math.min(maxQty, q + 1))}
                        disabled={q >= maxQty}
                        className="inline-flex size-11 items-center justify-center rounded-full border border-line-strong disabled:opacity-40"
                        aria-label="Un billet de plus"
                      >
                        <Plus className="size-5" aria-hidden />
                      </button>
                    </div>
                  </div>
                  <div className="sticky bottom-0 -mx-4 mt-6 border-t border-line bg-bg/90 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
                    <Button size="xl" block variant="glow" onClick={() => { setStep("pay"); window.scrollTo({ top: 0 }); }}>
                      Payer {formatFCFA(amount)} avec Wave
                    </Button>
                  </div>
                </>
              )}
            </section>
          </m.div>
        ) : (
          selected && (
            <m.div key="pay" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} transition={{ duration: 0.2 }}>
              <button type="button" onClick={() => setStep("choose")} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
                <ArrowLeft className="size-4" aria-hidden />
                Modifier ma sélection
              </button>
              <p className="mt-2 text-muted">
                {q} × {selected.name} · {ev.name}
              </p>

              {ev.wavePayLink ? (
                <section className="ring-signature mt-4 rounded-3xl p-5 text-center" aria-labelledby="payer">
                  <h1 id="payer" className="text-[15px] font-medium text-muted">
                    1. Payez avec Wave
                  </h1>
                  <ButtonLink href={waveAmountLink(ev.wavePayLink, amount)} external variant="glow" size="xl" block className="mt-3 whitespace-normal">
                    <Wallet className="size-6 shrink-0" aria-hidden />
                    Payer {formatFCFA(amount)} avec Wave
                  </ButtonLink>
                  <p className="mt-3 text-sm leading-relaxed text-muted">
                    Wave s&apos;ouvre avec le montant déjà rempli ; revenez ici ensuite pour saisir la référence de transaction.
                  </p>
                </section>
              ) : (
              <section className="ring-signature mt-4 rounded-3xl p-5 text-center" aria-labelledby="payer">
                <h1 id="payer" className="text-[15px] font-medium text-muted">
                  1. Envoyez par Wave
                </h1>
                <p className="mt-1 whitespace-nowrap font-display text-[clamp(30px,9vw,48px)] font-extrabold tabular">{formatFCFA(amount)}</p>
                <p className="mt-3 text-sm text-muted">au numéro</p>
                <p className="mt-1 font-mono text-[34px] font-bold leading-none tracking-wider tabular">{formatLocalPhone(ev.waveNumber)}</p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={async () => ((await copyText(ev.waveNumber)) ? toast.success("Numéro copié.") : toast.error("Copie impossible."))}>
                    <Copy className="size-4" aria-hidden />
                    Numéro
                  </Button>
                  <Button variant="secondary" onClick={async () => ((await copyText(String(amount))) ? toast.success("Montant copié.") : toast.error("Copie impossible."))}>
                    <Copy className="size-4" aria-hidden />
                    Montant
                  </Button>
                </div>
              </section>
              )}

              <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4">
                <h2 className="font-display text-lg font-bold">2. Indiquez votre paiement</h2>
                <TextField
                  label="Référence de la transaction Wave"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  value={waveRef}
                  onChange={(e) => setWaveRef(e.target.value)}
                  error={errors.ref}
                  hint="Dans l'appli Wave, ouvrez ce paiement dans votre historique : copiez l'identifiant de la transaction."
                  inputClassName="font-mono uppercase tracking-wider"
                />
                <TextField label="Nom complet" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
                <TextField
                  label="Téléphone WhatsApp"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="07 00 00 00 00"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  error={errors.phone}
                  hint="Indicatif +225 ajouté si vous l'omettez. Vos billets vous seront envoyés ici."
                />
                {errors.form && (
                  <p role="alert" className="rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
                    {errors.form}
                  </p>
                )}
                <Button type="submit" size="xl" block loading={sending}>
                  <Wallet className="size-5" aria-hidden />
                  J&apos;ai payé, envoyer ma commande
                </Button>
                <p className="flex items-start gap-2 text-sm text-muted">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
                  L&apos;organisateur vérifie votre paiement puis valide vos billets. Une commande non validée expire après {ORDER_TTL_HOURS} h.
                </p>
              </form>
            </m.div>
          )
        )}
      </AnimatePresence>
    </Shell>
  );
}
