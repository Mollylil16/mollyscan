"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, m } from "motion/react";
import { ArrowLeft, ArrowRight, CalendarDays, MapPin, Pencil, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { formatEventDate, formatFCFA } from "@/lib/format";
import { useHydrated } from "@/lib/client/hooks";
import { uuid } from "@/lib/client/ids";
import { Skeleton } from "@/components/ui/misc";
import {
  hasTicketErrors,
  initialInfo,
  initialTickets,
  looksPaidName,
  onlineQty,
  potentialRevenue,
  totalOnline,
  toCreateInput,
  toStartsAt,
  totalTickets,
  validateInfo,
  validateTickets,
  type InfoDraft,
  type InfoErrors,
  type PosterDraft,
  type TicketsDraft,
  type TicketsErrors,
} from "./draft";
import { StepInfos } from "./step-infos";
import { StepTickets } from "./step-tickets";
import { PosterPicker } from "./poster-picker";
import { PublishScreen, usePublish } from "./publish";
import type { CreaDraft } from "./creative-picker";

const STEPS = [
  { id: "infos", label: "Infos", title: "Votre événement", sub: "L'essentiel, tel qu'il apparaîtra sur les tickets." },
  { id: "tickets", label: "Tickets", title: "Vos catégories de tickets", sub: "Un tarif, plusieurs tarifs, des invités : tout est possible." },
  { id: "affiche", label: "Affiche", title: "Votre affiche", sub: "Elle devient le visuel de chaque ticket." },
  { id: "recap", label: "Récapitulatif", title: "Tout est prêt ?", sub: "Vérifiez avant de générer les tickets." },
] as const;

const nf = new Intl.NumberFormat("fr-FR");

const DRAFT_KEY = "ms-wizard-draft";
type SavedDraft = { v: 1; clientRef: string; step: number; info: InfoDraft; tickets: TicketsDraft };

function loadDraft(): SavedDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SavedDraft;
    return d?.v === 1 && d.clientRef ? d : null;
  } catch {
    return null;
  }
}

export function clearWizardDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* stockage indisponible */
  }
}

/** Le brouillon vit dans sessionStorage : on ne rend l'assistant qu'une fois côté navigateur. */
export function Wizard() {
  const hydrated = useHydrated();
  if (!hydrated) {
    return (
      <div className="mx-auto max-w-2xl" aria-busy>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-6 h-2 w-full" />
        <Skeleton className="mt-8 h-9 w-2/3" />
        <Skeleton className="mt-8 h-64 rounded-3xl" />
      </div>
    );
  }
  return <WizardInner />;
}

function WizardInner() {
  const [saved] = useState(loadDraft);
  // clé de création conservée : rejouer la création (réseau coupé, reconnexion) ne crée pas de doublon
  const [clientRef] = useState(() => saved?.clientRef ?? uuid());
  // l'affiche n'est pas conservée (trop lourde) : si besoin, on la redemande
  const [step, setStep] = useState(() => Math.min(saved?.step ?? 0, 2));
  const [dir, setDir] = useState(1);
  const [info, setInfo] = useState<InfoDraft>(() => ({ ...initialInfo, ...saved?.info }));
  const [tickets, setTickets] = useState<TicketsDraft>(() =>
    saved?.tickets
      ? { ...initialTickets(), ...saved.tickets, categories: saved.tickets.categories.map((c) => ({ ...c, online: c.online ?? "" })) }
      : initialTickets(),
  );
  const [poster, setPoster] = useState<PosterDraft | null>(null);
  // créas par catégorie (non conservées dans le brouillon : trop lourdes)
  const [creatives, setCreatives] = useState<Record<string, CreaDraft>>({});

  useEffect(() => {
    try {
      const d: SavedDraft = { v: 1, clientRef, step, info, tickets };
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      /* stockage plein ou indisponible : l'assistant fonctionne sans */
    }
  }, [clientRef, step, info, tickets]);
  const [infoErrors, setInfoErrors] = useState<InfoErrors>({});
  const [ticketErrors, setTicketErrors] = useState<TicketsErrors>({ byKey: {} });
  const [posterError, setPosterError] = useState<string | null>(null);

  const startsAt = useMemo(() => (info.date ? toStartsAt(info) : new Date(0).toISOString()), [info]);
  const total = totalTickets(tickets.categories);
  const input = useMemo(() => (step === 3 ? toCreateInput(info, tickets, clientRef) : null), [step, info, tickets, clientRef]);
  const { state: publishState, run, resumePath } = usePublish({ input, poster, onDone: clearWizardDraft, resumePath: "/evenements/nouveau", enableOnline: tickets.onlineEnabled && totalOnline(tickets.categories, true) > 0,
    creatives: tickets.categories.flatMap((c, index) => (creatives[c.key] ? [{ index, crea: creatives[c.key] }] : [])),
  });

  const previewTypes = tickets.categories.map((c) => ({
    key: c.key,
    name: c.name.trim(),
    kind: c.kind,
    price: c.kind === "paid" ? parseInt(c.price || "0", 10) || 0 : null,
    color: c.color,
  }));

  function go(to: number) {
    setDir(to > step ? 1 : -1);
    setStep(to);
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function next() {
    if (step === 0) {
      const e = validateInfo(info);
      setInfoErrors(e);
      if (Object.keys(e).length) return focusFirstError();
    }
    if (step === 1) {
      const e = validateTickets(tickets);
      setTicketErrors(e);
      if (hasTicketErrors(e)) return focusFirstError();
    }
    if (step === 2) {
      if (!poster) {
        setPosterError("Ajoutez l'affiche pour continuer : elle sert de visuel à tous les tickets.");
        return;
      }
      setPosterError(null);
    }
    go(step + 1);
  }

  function focusFirstError() {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>("[aria-invalid='true'], [role='alert']");
      el?.focus?.();
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  const S = STEPS[step];

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/tableau-de-bord" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden />
        Tableau de bord
      </Link>

      {/* progression */}
      <nav aria-label="Étapes" className="mt-4">
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                disabled={i > step}
                onClick={() => i < step && go(i)}
                aria-current={i === step ? "step" : undefined}
                className="group flex w-full flex-col gap-2 text-left disabled:cursor-default"
              >
                <span className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <span className={cn("block h-full rounded-full bg-signature transition-[width] duration-500", i < step ? "w-full" : i === step ? "w-1/2" : "w-0")} />
                </span>
                <span className={cn("hidden text-xs font-semibold sm:block", i === step ? "text-fg" : i < step ? "text-muted group-hover:text-fg" : "text-subtle")}>
                  {i + 1}. {s.label}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-subtle sm:hidden">
          Étape {step + 1} sur 4 · {S.label}
        </p>
      </nav>

      <header className="mt-6">
        <h1 className="font-display text-3xl font-bold tracking-tight">{S.title}</h1>
        <p className="mt-1 text-muted">{S.sub}</p>
      </header>

      <div className="relative mt-8">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <m.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -28 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            {step === 0 && <StepInfos value={info} onChange={setInfo} errors={infoErrors} />}
            {step === 1 && (
              <StepTickets
                value={tickets}
                onChange={setTickets}
                errors={ticketErrors}
                creatives={creatives}
                onCreative={(key, c) =>
                  setCreatives((prev) => {
                    const next = { ...prev };
                    if (c) next[key] = c;
                    else delete next[key];
                    return next;
                  })
                }
                preview={{ eventName: info.name, startsAt, venue: info.venue }}
              />
            )}
            {step === 2 && (
              <>
                <PosterPicker
                  value={poster}
                  onChange={(p) => {
                    setPoster(p);
                    setPosterError(null);
                  }}
                  types={previewTypes}
                  eventName={info.name}
                  startsAt={startsAt}
                  venue={info.venue}
                />
                {posterError && (
                  <p role="alert" tabIndex={-1} className="mt-4 rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
                    {posterError}
                  </p>
                )}
              </>
            )}
            {step === 3 && poster && (
              <Recap info={info} tickets={tickets} poster={poster} startsAt={startsAt} onEdit={go} creaKeys={Object.keys(creatives)} />
            )}
          </m.div>
        </AnimatePresence>
      </div>

      {/* barre d'action collée en bas sur mobile */}
      <div className="sticky bottom-0 z-20 -mx-4 mt-10 border-t border-line bg-bg/90 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:backdrop-blur-none">
        <div className="flex items-center gap-3">
          {step > 0 && (
            <Button variant="secondary" size="lg" onClick={() => go(step - 1)} aria-label="Étape précédente">
              <ArrowLeft className="size-5" aria-hidden />
              <span className="hidden sm:inline">Retour</span>
            </Button>
          )}
          {step < 3 ? (
            <Button size="lg" className="flex-1" onClick={next}>
              Continuer
              <ArrowRight className="size-5" aria-hidden />
            </Button>
          ) : (
            <Button size="lg" variant="glow" className="flex-1" onClick={() => run()} loading={publishState.status === "running"}>
              <Sparkles className="size-5" aria-hidden />
              Créer et générer {nf.format(total)} tickets
            </Button>
          )}
        </div>
      </div>

      {poster && (
        <PublishScreen
          state={publishState}
          planned={total}
          backgroundUrl={poster.backgroundUrl}
          onRetry={() => publishState.status === "error" && run(publishState.step)}
          resumePath={resumePath}
        />
      )}
    </div>
  );
}

function EditBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-accent hover:bg-surface-2"
      aria-label={label}
    >
      <Pencil className="size-4" aria-hidden />
      Modifier
    </button>
  );
}

function Recap({
  info,
  tickets,
  poster,
  startsAt,
  onEdit,
  creaKeys,
}: {
  creaKeys: string[];
  info: InfoDraft;
  tickets: TicketsDraft;
  poster: PosterDraft;
  startsAt: string;
  onEdit: (step: number) => void;
}) {
  const total = totalTickets(tickets.categories);
  const revenue = potentialRevenue(tickets.categories, tickets.onlineEnabled);
  const online = totalOnline(tickets.categories, tickets.onlineEnabled);

  return (
    <div className="flex flex-col gap-4">
      <section className="flex gap-4 rounded-3xl border border-line bg-surface p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:) */}
        <img src={poster.backgroundUrl} alt="" className="aspect-[16/9] w-28 shrink-0 self-start rounded-xl object-cover sm:w-36" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-display text-lg font-bold leading-tight">{info.name}</h2>
            <EditBtn onClick={() => onEdit(0)} label="Modifier les informations" />
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <CalendarDays className="size-4 shrink-0" aria-hidden /> {formatEventDate(startsAt)}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden /> <span className="truncate">{info.venue}</span>
          </p>
          <button type="button" onClick={() => onEdit(2)} className="mt-2 min-h-11 text-sm font-semibold text-accent underline-offset-4 hover:underline">
            Changer l&apos;affiche
          </button>
        </div>
      </section>

      <section className="rounded-3xl border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold">Tickets</h2>
          <EditBtn onClick={() => onEdit(1)} label="Modifier les tickets" />
        </div>
{tickets.categories.some((c) => c.kind === "invite" && looksPaidName(c.name)) && (
          <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl bg-[rgb(255_181_71/0.14)] px-3 py-2.5 text-sm font-medium text-warn">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            Une catégorie au nom de tarif ({tickets.categories.filter((c) => c.kind === "invite" && looksPaidName(c.name)).map((c) => `« ${c.name.trim()} »`).join(", ")}) est réglée en
            « Invité spécial » : ses billets seront gratuits. Vérifiez avant de générer.
          </p>
        )}
        <div className="-mx-1 mt-3 overflow-x-auto">
          <table className="w-full min-w-[340px] text-left text-sm">
            <thead className="text-subtle">
              <tr>
                <th className="px-1 py-2 font-medium">Catégorie</th>
                <th className="px-1 py-2 font-medium">Type · prix</th>
                <th className="px-1 py-2 text-right font-medium">Imprimés</th>
                <th className="px-1 py-2 text-right font-medium">En ligne</th>
              </tr>
            </thead>
            <tbody>
              {tickets.categories.map((c) => (
                <tr key={c.key} className="border-t border-line align-top">
                  <td className="px-1 py-3">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="size-3 shrink-0 rounded-full ring-1 ring-inset ring-black/20" style={{ background: c.color }} aria-hidden />
                      <span className="break-words">{c.name}</span>
                    </span>
                    {creaKeys.includes(c.key) && <span className="mt-1 block text-xs text-accent">Créa spécifique</span>}
                  </td>
                  <td className="px-1 py-3">
                    {c.kind === "paid" ? (
                      <>
                        <span className="block font-medium">Payant</span>
                        <span className="tabular text-muted">{formatFCFA(parseInt(c.price || "0", 10))}</span>
                      </>
                    ) : (
                      <span className="block font-medium text-[#D4AF37]">Gratuit (invité)</span>
                    )}
                  </td>
                  <td className="px-1 py-3 text-right font-semibold tabular">{nf.format(c.quantity)}</td>
                  <td className="px-1 py-3 text-right tabular text-muted">{nf.format(onlineQty(c, tickets.onlineEnabled))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex items-baseline justify-between border-t border-line-strong pt-3">
          <span className="font-semibold">Total</span>
          <span className="font-display text-xl font-extrabold tabular">{nf.format(total)} tickets</span>
        </div>
        {revenue > 0 && <p className="mt-1 text-right text-sm text-muted">Recette si tout est vendu : {formatFCFA(revenue)}</p>}
        <p className="mt-3 text-sm text-muted">
          Vente en ligne :{" "}
          <strong className="text-fg">{tickets.onlineEnabled && online > 0 ? `oui, ${nf.format(online)} billets` : "non"}</strong>
        </p>
        <p className="mt-1 text-sm text-muted">
          Revente sur place :{" "}
          <strong className="text-fg">
            {tickets.allowResale ? (tickets.resaleLimit ? `oui, jusqu'à ${nf.format(parseInt(tickets.resaleLimit, 10))} tickets` : "oui, sans limite") : "non"}
          </strong>
        </p>
      </section>

      <p className="rounded-2xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-muted">
        Après la génération, les catégories et les quantités ne pourront plus être modifiées : chaque ticket reçoit un code
        unique et définitif.
      </p>
    </div>
  );
}
