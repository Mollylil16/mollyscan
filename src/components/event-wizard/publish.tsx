"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import { supabase } from "@/lib/client/auth";
import type { AttachPosterInput, CreateEventInput, EventDTO, UpdateOnlineSalesInput } from "@/types/contracts";
import type { PosterDraft } from "./draft";
import type { CreaDraft } from "./creative-picker";

export type PublishStep = "create" | "upload" | "attach" | "creatives" | "generate";
const ORDER: PublishStep[] = ["create", "upload", "attach", "creatives", "generate"];
const LABELS: Record<PublishStep, string> = {
  create: "Création de l'événement",
  upload: "Envoi de l'affiche et du fond de ticket",
  attach: "Association au ticket",
  creatives: "Créas des catégories",
  generate: "Génération des QR codes uniques",
};

export type PublishState =
  | { status: "idle" }
  | { status: "running"; step: PublishStep; eventId: string | null }
  | { status: "error"; step: PublishStep; eventId: string | null; message: string; authExpired?: boolean }
  | { status: "done"; eventId: string; generated: number | null };

async function uploadWithRetry(path: string, blob: Blob) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await supabase().storage.from("posters").upload(path, blob, {
      upsert: true,
      contentType: "image/jpeg",
      cacheControl: "3600",
    });
    if (!error) return;
    lastErr = error;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  throw new Error(
    (lastErr as { message?: string })?.message?.includes("Payload too large")
      ? "Image trop lourde pour l'envoi."
      : "L'envoi de l'image a échoué. Vérifiez votre connexion et réessayez.",
  );
}

/**
 * Enchaîne création → envoi Storage → association → génération.
 * En cas d'échec, `run(step)` reprend à l'étape fautive sans recréer ce qui existe déjà.
 */
class AuthExpiredError extends Error {}

export function usePublish({
  input,
  poster,
  existingEventId,
  onDone,
  resumePath,
  enableOnline,
  creatives,
}: {
  /** créas par catégorie, repérées par l'ordre des catégories */
  creatives?: { index: number; crea: CreaDraft }[];
  /** active la vente en ligne (PATCH /online) une fois les tickets générés */
  enableOnline?: boolean;
  input: CreateEventInput | null;
  poster: PosterDraft | null;
  existingEventId?: string;
  onDone?: () => void;
  /** page où revenir après reconnexion */
  resumePath?: string;
}) {
  const [state, setState] = useState<PublishState>({ status: "idle" });
  const eventIdRef = useRef<string | null>(existingEventId ?? null);
  const running = useRef(false);

  /** non bloquant : en cas d'échec, l'organisateur l'active depuis l'onglet « Vente en ligne » */
  const activateOnline = useCallback(
    async (ev: EventDTO | null) => {
      if (!enableOnline || !eventIdRef.current) return;
      try {
        const event = ev ?? (await api<{ event: EventDTO }>(`/api/events/${eventIdRef.current}`)).event;
        const body: UpdateOnlineSalesInput = {
          enabled: true,
          quotas: event.ticketTypes.filter((t) => t.kind === "paid").map((t) => ({ ticketTypeId: t.id, onlineQuantity: t.onlineQuantity ?? 0 })),
        };
        await api(`/api/events/${eventIdRef.current}/online`, { method: "PATCH", body });
      } catch {
        /* activation manuelle possible ensuite */
      }
    },
    [enableOnline],
  );

  const run = useCallback(
    async (from: PublishStep = eventIdRef.current ? "upload" : "create") => {
      if (running.current || (!poster && from !== "generate")) return;
      running.current = true;
      let step: PublishStep = from;
      try {
        for (step of ORDER.slice(ORDER.indexOf(from))) {
          setState({ status: "running", step, eventId: eventIdRef.current });
          // session vérifiée avant chaque étape : une expiration est expliquée, pas confondue avec une panne
          const { data: auth } = await supabase().auth.getUser();
          if (!auth.user) throw new AuthExpiredError();
          if (step === "create") {
            if (!input) throw new Error("Informations manquantes.");
            const { event } = await api<{ event: EventDTO }>("/api/events", { body: input });
            eventIdRef.current = event.id;
          } else if (step === "upload") {
            const base = `${auth.user.id}/${eventIdRef.current}`;
            await uploadWithRetry(`${base}/poster.jpg`, poster!.poster);
            await uploadWithRetry(`${base}/ticket-bg.jpg`, poster!.background);
          } else if (step === "creatives") {
            if (!creatives?.length) continue;
            const { event } = await api<{ event: EventDTO }>(`/api/events/${eventIdRef.current}`);
            const types = [...event.ticketTypes].sort((a, b) => a.sort - b.sort);
            for (const { index, crea } of creatives) {
              const type = types[index];
              if (!type) continue;
              const base = `${auth.user.id}/${eventIdRef.current}/types/${type.id}`;
              await uploadWithRetry(`${base}-poster.jpg`, crea.poster);
              await uploadWithRetry(`${base}-bg.jpg`, crea.background);
              await api(`/api/events/${eventIdRef.current}/ticket-types/${type.id}/poster`, {
                body: { posterPath: `${base}-poster.jpg`, ticketBgPath: `${base}-bg.jpg`, bgAspect: crea.bgAspect },
              });
            }
          } else if (step === "attach") {
            const base = `${auth.user.id}/${eventIdRef.current}`;
            const body: AttachPosterInput = { posterPath: `${base}/poster.jpg`, ticketBgPath: `${base}/ticket-bg.jpg` };
            await api(`/api/events/${eventIdRef.current}/poster`, { body });
          } else {
            try {
              const res = await api<{ event: EventDTO; generated: number }>(`/api/events/${eventIdRef.current}/generate`, {
                method: "POST",
                body: {},
                timeoutMs: 120_000,
              });
              await activateOnline(res.event);
              setState({ status: "done", eventId: eventIdRef.current!, generated: res.generated });
              onDone?.();
            } catch (e) {
              if (e instanceof ApiClientError && e.status === 409) {
                await activateOnline(null);
                setState({ status: "done", eventId: eventIdRef.current!, generated: null });
                onDone?.();
              } else throw e;
            }
          }
        }
      } catch (e) {
        const expired = e instanceof AuthExpiredError || (e instanceof ApiClientError && e.status === 401);
        setState({
          status: "error",
          step,
          eventId: eventIdRef.current,
          authExpired: expired,
          message: expired
            ? "Votre session a expiré. Reconnectez-vous : votre brouillon est conservé sur ce téléphone (l'affiche pourra vous être redemandée)."
            : errorMessage(e),
        });
      } finally {
        running.current = false;
      }
    },
    [input, poster, onDone, activateOnline, creatives],
  );

  return { state, run, resumePath };
}

function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dur = reduce ? 0 : Math.min(1400, 500 + to * 2);
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = dur === 0 ? 1 : Math.min(1, (t - start) / dur);
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{new Intl.NumberFormat("fr-FR").format(n)}</>;
}

/** Écran de génération : montre honnêtement chaque étape, puis le résultat réel. */
export function PublishScreen({
  state,
  planned,
  backgroundUrl,
  onRetry,
  onFinish,
  resumePath,
}: {
  state: PublishState;
  planned: number;
  backgroundUrl: string;
  onRetry: () => void;
  /** si fourni, le bouton final appelle cette fonction au lieu de naviguer */
  onFinish?: () => void;
  /** page où revenir après reconnexion */
  resumePath?: string;
}) {
  if (state.status === "idle") return null;
  const currentIdx = state.status === "done" ? ORDER.length : ORDER.indexOf(state.step);
  const done = state.status === "done";
  const count = done ? (state.generated ?? planned) : planned;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-bg px-4 py-10" role="dialog" aria-modal aria-labelledby="pub-title">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <div className="relative w-full max-w-md text-center">
        {/* pile de tickets qui se distribuent : montre la multiplication affiche → N tickets */}
        <div className="relative mx-auto h-52 w-full" aria-hidden>
          {[-1, 0, 1].map((i) => (
            <m.div
              key={i}
              className="absolute left-1/2 top-10 h-[124px] w-[220px] -ml-[110px] overflow-hidden rounded-xl shadow-[0_20px_40px_-12px_rgb(0_0_0/0.7)] ring-1 ring-white/10"
              initial={{ rotate: 0, x: 0, y: 20, opacity: 0 }}
              animate={{
                rotate: done ? i * 12 : i * 4,
                x: done ? i * 90 : i * 10,
                y: done ? Math.abs(i) * 14 : 0,
                opacity: 1,
              }}
              transition={{ type: "spring", stiffness: 160, damping: 18, delay: 0.1 + (i + 1) * 0.08 }}
              style={{ zIndex: i === 0 ? 3 : 1 }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:) */}
              <img src={backgroundUrl} alt="" className="size-full object-cover" />
              <div className="absolute inset-y-0 left-[75%] right-0 border-l border-dashed border-white/50 bg-black/45">
                <div className="absolute left-[14%] top-[28%] aspect-square w-[72%] rounded-sm bg-white p-[6%]">
                  <div className="size-full bg-[repeating-linear-gradient(90deg,#0B0B12_0_3px,transparent_3px_5px),repeating-linear-gradient(0deg,#0B0B12_0_3px,transparent_3px_6px)] opacity-80" />
                </div>
              </div>
            </m.div>
          ))}
        </div>

        <div className="mt-8">
          {done ? (
            <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <p id="pub-title" className="font-display text-6xl font-extrabold tabular text-signature">
                <CountUp to={count} />
              </p>
              <p className="mt-2 font-display text-xl font-bold">{state.generated === null ? "tickets déjà générés" : "tickets uniques créés"}</p>
              <p className="mt-2 text-muted">Chaque QR est signé et ne pourra passer qu&apos;une seule fois au portail.</p>
              {onFinish ? (
                <Button size="lg" block className="mt-8" onClick={onFinish}>
                  Ouvrir le centre de contrôle
                </Button>
              ) : (
                <ButtonLink href={`/evenements/${state.eventId}`} size="lg" block className="mt-8">
                  Ouvrir le centre de contrôle
                </ButtonLink>
              )}
            </m.div>
          ) : (
            <>
              <h2 id="pub-title" className="font-display text-2xl font-bold">
                {state.status === "error" ? "Une étape a échoué" : `Préparation de ${new Intl.NumberFormat("fr-FR").format(planned)} tickets…`}
              </h2>
              <ol className="mx-auto mt-6 max-w-sm space-y-3 text-left">
                {ORDER.map((s, i) => {
                  const isErr = state.status === "error" && i === currentIdx;
                  const isDone = i < currentIdx;
                  const isNow = state.status === "running" && i === currentIdx;
                  return (
                    <li key={s} className={cn("flex items-center gap-3 text-[15px]", i > currentIdx && "text-subtle")}>
                      <span
                        className={cn(
                          "inline-flex size-7 shrink-0 items-center justify-center rounded-full",
                          isDone && "bg-[rgb(61_220_132/0.16)] text-ok",
                          isNow && "bg-[rgb(124_92_255/0.2)] text-accent",
                          isErr && "bg-[rgb(255_107_122/0.16)] text-danger",
                          !isDone && !isNow && !isErr && "bg-surface-2",
                        )}
                        aria-hidden
                      >
                        {isDone ? <Check className="size-4" /> : isNow ? <LoaderCircle className="size-4 animate-spin-slow" /> : isErr ? <CircleAlert className="size-4" /> : null}
                      </span>
                      <span className={cn(isNow && "font-semibold text-fg")}>
                        {LABELS[s]}
                        <span className="sr-only">{isDone ? " : terminé" : isNow ? " : en cours" : isErr ? " : échec" : ""}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
              {state.status === "error" && (
                <div className="mt-6" role="alert">
                  <p className="rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">{state.message}</p>
                  <div className="mt-4 flex flex-col gap-3">
                    {state.authExpired ? (
                      <ButtonLink href={`/connexion?next=${encodeURIComponent(resumePath ?? (state.eventId ? `/evenements/${state.eventId}` : "/evenements/nouveau"))}`} size="lg" block>
                        Me reconnecter
                      </ButtonLink>
                    ) : (
                      <Button size="lg" onClick={onRetry} block>
                        Reprendre à cette étape
                      </Button>
                    )}
                    {state.eventId && (
                      <ButtonLink href={`/evenements/${state.eventId}`} variant="ghost" block>
                        Terminer plus tard depuis l&apos;événement
                      </ButtonLink>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
