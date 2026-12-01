"use client";

import { AnimatePresence, m } from "motion/react";
import { Ban, CircleCheckBig, Crown, LoaderCircle, OctagonX, ServerCrash, ShieldX, TriangleAlert, WifiOff } from "lucide-react";
import type { ScanResponseDTO } from "@/types/contracts";
import { formatSerial, formatTime } from "@/lib/format";
import { readableOn } from "@/lib/client/ticket-canvas";

export type ScanDisplayBody =
  | { kind: "pending" }
  | { kind: "result"; res: ScanResponseDTO; manual?: boolean }
  | { kind: "network" }
  | { kind: "server"; message: string };
export type ScanDisplay = { id: number } & ScanDisplayBody;

type Look = {
  bg: string;
  fg: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  sub?: string;
  /** mention discrète sous le titre */
  note?: string;
};

function lookFor(d: ScanDisplay): Look | null {
  if (d.kind === "pending") return null;
  if (d.kind === "network")
    return { bg: "#1E2433", fg: "#FFFFFF", icon: WifiOff, title: "PAS DE RÉSEAU", sub: "Scan non validé — réessayez" };
  if (d.kind === "server")
    return { bg: "#1E2433", fg: "#FFFFFF", icon: ServerCrash, title: "ERREUR", sub: `${d.message} Scan non validé — réessayez.` };
  const r = d.res;
  switch (r.result) {
    case "ok":
      return {
        bg: "#0F7A37",
        fg: "#FFFFFF",
        icon: CircleCheckBig,
        title: "ENTRÉE VALIDE",
        note: r.replayed ? "(validé lors de l'essai précédent)" : undefined,
      };
    case "already_used": {
      const when = r.firstUsedAt ? `à ${formatTime(r.firstUsedAt)}` : "";
      const who = r.firstUsedBy ? `par ${r.firstUsedBy}` : "";
      return { bg: "#C8102E", fg: "#FFFFFF", icon: OctagonX, title: "DÉJÀ UTILISÉ", sub: [when, who].filter(Boolean).join(" ") || r.message };
    }
    case "invalid":
      return { bg: "#C8102E", fg: "#FFFFFF", icon: ShieldX, title: "TICKET INVALIDE", sub: "QR inconnu ou falsifié. Refusez l'entrée." };
    case "wrong_event":
      return { bg: "#F59E0B", fg: "#0B0B12", icon: TriangleAlert, title: "AUTRE ÉVÉNEMENT", sub: "Ce ticket est pour un autre événement. Refusez l'entrée." };
    case "void":
      return { bg: "#F59E0B", fg: "#0B0B12", icon: Ban, title: "TICKET ANNULÉ", sub: "Ticket annulé par l'organisateur. Refusez l'entrée." };
  }
}

/**
 * Retour de scan plein écran, lisible à 1 m dans une entrée sombre.
 * Vert uniquement quand le serveur a répondu « ok ».
 */
export function ResultOverlay({ display, onDismiss }: { display: ScanDisplay | null; onDismiss: () => void }) {
  const look = display ? lookFor(display) : null;
  const ticket = display?.kind === "result" ? display.res.ticket : null;
  const result = display?.kind === "result" ? display.res.result : null;

  return (
    <>
      <div className="sr-only" aria-live="assertive" role="alert">
        {look ? `${look.title}. ${look.sub ?? ""} ${look.note ?? ""} ${ticket ? `${ticket.typeName}, ${formatSerial(ticket.serial)}` : ""}` : ""}
      </div>
      <AnimatePresence>
        {display?.kind === "pending" && (
          <m.div
            key="pending"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/55"
          >
            <div className="flex items-center gap-3 rounded-full bg-black/80 px-5 py-3 text-lg font-semibold text-white">
              <LoaderCircle className="size-6 animate-spin-slow" aria-hidden />
              Vérification…
            </div>
          </m.div>
        )}
        {look && (
          <m.button
            type="button"
            key={display?.id}
            onClick={onDismiss}
            aria-label="Fermer et scanner le suivant"
            initial={{ opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6 pb-[env(safe-area-inset-bottom)] text-center"
            style={{ background: look.bg, color: look.fg }}
          >
            <m.span initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 22 }}>
              <look.icon className="size-28 sm:size-36" aria-hidden />
            </m.span>
            <span className="mt-6 font-display text-[44px] font-extrabold leading-[0.95] tracking-tight sm:text-7xl">{look.title}</span>
            {look.sub && <span className="mt-4 max-w-md text-2xl font-semibold leading-snug sm:text-3xl">{look.sub}</span>}
            {look.note && <span className="mt-3 text-base font-medium opacity-85">{look.note}</span>}

            {ticket && result === "ok" && (
              <span className="mt-8 flex max-w-full flex-col items-center gap-3">
                <span
                  className="inline-flex max-w-[calc(100vw-48px)] items-center gap-3 break-all rounded-[28px] px-6 py-3 font-display text-[clamp(26px,10vw,60px)] font-extrabold uppercase leading-tight ring-4 ring-white/90"
                  style={{ background: ticket.color, color: readableOn(ticket.color) }}
                >
                  {ticket.kind === "invite" && <Crown className="size-10" aria-hidden />}
                  {ticket.kind === "invite" && ticket.typeName.toLowerCase().startsWith("invit") ? "INVITÉ" : ticket.typeName}
                </span>
                {ticket.kind === "invite" && !ticket.typeName.toLowerCase().startsWith("invit") && (
                  <span className="text-xl font-bold">INVITÉ</span>
                )}
                <span className="font-mono text-3xl font-bold">{formatSerial(ticket.serial)}</span>
                {ticket.buyerName && <span className="text-xl font-medium opacity-90">{ticket.buyerName}</span>}
              </span>
            )}
            {result === "ok" && display?.kind === "result" && display.manual && (
              <span className="mt-6 rounded-2xl bg-black/30 px-4 py-2 text-lg font-bold">Saisie manuelle — vérifiez le ticket papier</span>
            )}
            {ticket && result !== "ok" && (
              <span className="mt-6 text-xl font-medium opacity-90">
                {ticket.typeName} · {formatSerial(ticket.serial)}
              </span>
            )}
            <span className="absolute inset-x-0 bottom-[max(24px,env(safe-area-inset-bottom))] text-base font-medium opacity-75">
              Touchez l&apos;écran pour continuer
            </span>
          </m.button>
        )}
      </AnimatePresence>
    </>
  );
}
