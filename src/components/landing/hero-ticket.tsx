"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { RotateCcw } from "lucide-react";
import { POSTER_REGION, QR, STUB, TEXT, TICKET_H, TICKET_W, CODE_UNDER_QR } from "@/lib/ticket-layout";

/** % horizontal / vertical d'une coordonnée du canevas 1080×1920 */
const px = (v: number) => `${(v / TICKET_W) * 100}%`;
const py = (v: number) => `${(v / TICKET_H) * 100}%`;
/** taille de police relative à la largeur du ticket (unités conteneur) */
const fz = (v: number) => `${(v / TICKET_W) * 100}cqw`;
const pct = (v: number, total: number) => Math.round((v / total) * 10000) / 100;

/** Affiche de démonstration (fictive), entièrement en CSS : aucun fichier image à charger. */
function DemoPoster() {
  return (
    <div
      className="relative size-full overflow-hidden"
      style={{
        background:
          "radial-gradient(70% 60% at 70% 30%, #FFB547 0%, #FF5C8A 38%, #7C5CFF 70%, #1A1036 100%)",
        containerType: "inline-size",
      }}
    >
      <div
        aria-hidden
        className="absolute rounded-full"
        style={{ width: "46%", aspectRatio: "1", right: "10%", top: "12%", background: "radial-gradient(circle at 35% 35%, #FFE3A3, #FFB547 55%, #FF7A59)" , boxShadow: "0 0 60px 10px rgb(255 181 71 / .45)" }}
      />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-1/2" style={{ background: "linear-gradient(to top, rgb(11 11 18 / .85), transparent)" }} />
      <div className="absolute left-[7%] top-[8%] font-mono text-white/85" style={{ fontSize: "4.2cqw", letterSpacing: "0.3em" }}>
        VOL. 7
      </div>
      <div className="absolute bottom-[9%] left-[7%] right-[7%] text-white">
        <div className="font-display font-extrabold leading-[0.88]" style={{ fontSize: "15cqw" }}>
          AFRO
          <br />
          NIGHT
        </div>
        <div className="mt-[3%] flex items-center justify-between font-semibold uppercase" style={{ fontSize: "4cqw", letterSpacing: "0.12em" }}>
          <span>Sam. 14 déc.</span>
          <span>Le Phare · Dakar</span>
        </div>
      </div>
    </div>
  );
}

type Phase = 0 | 1 | 2;

export function HeroTicket({ qrPath, qrSize }: { qrPath: string; qrSize: number }) {
  const reduce = useReducedMotion();
  const [run, setRun] = useState(0);
  const [phase, setPhase] = useState<Phase>(0);

  useEffect(() => {
    if (reduce) {
      const t = setTimeout(() => setPhase(2), 0);
      return () => clearTimeout(t);
    }
    const t0 = setTimeout(() => setPhase(0), 0);
    const t1 = setTimeout(() => setPhase(1), 1300);
    const t2 = setTimeout(() => setPhase(2), 2300);
    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [run, reduce]);

  const isTicket = phase >= 1;
  const ease = [0.65, 0, 0.35, 1] as const;

  // Affiche carrée dans la zone POSTER_REGION (« contain » → centrée verticalement)
  const side = POSTER_REGION.w;
  const posterTop = POSTER_REGION.y + (POSTER_REGION.h - side) / 2;

  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      {/* étiquette d'étape : dit ce que montre l'animation */}
      <div className="mb-4 flex h-8 items-center justify-center" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <m.span
            key={isTicket ? "t" : "p"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface/80 px-3 py-1 text-xs font-semibold text-muted"
          >
            <span className={`size-1.5 rounded-full ${isTicket ? "bg-ok" : "bg-amber"}`} aria-hidden />
            {isTicket ? "Ticket 9:16 · QR signé · prêt à imprimer" : "1. Votre affiche, telle quelle"}
          </m.span>
        </AnimatePresence>
      </div>

      <div className="relative aspect-[9/16] w-full" role="img" aria-label="Animation : une affiche carrée se transforme en ticket vertical avec un QR code unique, une catégorie VIP et un prix.">
        {/* halo : dégradé radial, aucun filtre coûteux */}
        <div
          aria-hidden
          className="absolute -inset-12 rounded-[60px] transition-opacity duration-700"
          style={{
            background: "radial-gradient(closest-side, rgb(255 92 138 / .45), rgb(124 92 255 / .25) 55%, transparent)",
            opacity: isTicket ? 1 : 0.45,
          }}
        />
        {/* cadre du ticket */}
        <m.div
          className="absolute inset-0 overflow-hidden rounded-[26px] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]"
          style={{ containerType: "inline-size" }}
          initial={false}
          animate={{
            clipPath: isTicket
              ? "inset(0% 0% 0% 0% round 26px)"
              : `inset(${pct(posterTop, TICKET_H)}% ${pct(POSTER_REGION.x, TICKET_W)}% ${pct(TICKET_H - posterTop - side, TICKET_H)}% ${pct(POSTER_REGION.x, TICKET_W)}% round 18px)`,
          }}
          transition={{ duration: 0.9, ease }}
        >
          {/* fond « flou » : mêmes couleurs que l'affiche, en dégradés (pas de filter: blur) */}
          <div
            aria-hidden
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(80% 45% at 65% 22%, #FFB547 0%, #FF5C8A 40%, transparent 75%), radial-gradient(90% 60% at 30% 70%, #7C5CFF 0%, transparent 70%), #2A1240",
            }}
          />
          <div aria-hidden className="absolute inset-0" style={{ background: "rgba(8,8,14,.55)" }} />

          {/* affiche en contain */}
          <div
            className="absolute overflow-hidden rounded-[3cqw] shadow-[0_20px_40px_-10px_rgb(0_0_0/0.6)] ring-1 ring-white/15"
            style={{ left: px(POSTER_REGION.x), top: py(posterTop), width: px(side), aspectRatio: "1" }}
          >
            <DemoPoster />
          </div>

          {/* talon */}
          <m.div
            className="absolute overflow-hidden bg-white"
            style={{ left: px(STUB.x), top: py(STUB.y), width: px(STUB.w), height: py(STUB.h), borderRadius: "3.7cqw" }}
            initial={false}
            animate={{ y: phase === 2 ? "0%" : "115%" }}
            transition={{ duration: 0.7, ease: [0.2, 0.9, 0.3, 1] }}
          >
            {/* encoches */}
            <span aria-hidden className="absolute -left-[2.4cqw] -top-[2.4cqw] size-[4.8cqw] rounded-full bg-[#2a1a3a]" />
            <span aria-hidden className="absolute -right-[2.4cqw] -top-[2.4cqw] size-[4.8cqw] rounded-full bg-[#2a1a3a]" />
            <span aria-hidden className="absolute left-[6%] right-[6%] top-[2%] border-t-[0.4cqw] border-dashed border-[#D7D7E2]" />

            {/* QR */}
            <m.svg
              viewBox={`0 0 ${qrSize} ${qrSize}`}
              className="absolute"
              style={{ left: `${((QR.x - STUB.x) / STUB.w) * 100}%`, top: `${((QR.y - STUB.y) / STUB.h) * 100}%`, width: `${(QR.size / STUB.w) * 100}%` }}
              shapeRendering="crispEdges"
              initial={false}
              animate={{ opacity: phase === 2 ? 1 : 0, scale: phase === 2 ? 1 : 0.9 }}
              transition={{ delay: 0.35, duration: 0.4 }}
              aria-hidden
            >
              <rect width={qrSize} height={qrSize} fill="#fff" />
              <path d={qrPath} fill="#0B0B12" />
            </m.svg>
            <div
              className="absolute text-center font-mono font-bold text-[#0B0B12]"
              style={{ left: `${((QR.x - STUB.x) / STUB.w) * 100}%`, width: `${(QR.size / STUB.w) * 100}%`, top: `${((CODE_UNDER_QR.y - STUB.y) / STUB.h) * 100}%`, fontSize: fz(CODE_UNDER_QR.size), letterSpacing: "0.12em" }}
            >
              K7P9Q2XMAB
            </div>

            {/* textes */}
            <div className="absolute" style={{ left: `${((TEXT.x - STUB.x) / STUB.w) * 100}%`, right: "4%", top: `${((TEXT.eventName.y - STUB.y) / STUB.h) * 100}%` }}>
              <div className="font-display font-extrabold leading-[1.1] text-[#0B0B12]" style={{ fontSize: fz(TEXT.eventName.size) }}>
                Afro Night Vol. 7
              </div>
              <div className="mt-[6%] leading-snug text-[#4A4A5A]" style={{ fontSize: fz(TEXT.meta.size) }}>
                sam. 14 déc. 2026 · 21:00
                <br />
                Le Phare, Dakar
              </div>
              <m.div
                className="mt-[7%] inline-flex items-center rounded-full bg-[#7C5CFF] font-display font-bold text-white"
                style={{ fontSize: fz(TEXT.badge.size), padding: "0.9cqw 2cqw" }}
                initial={false}
                animate={{ scale: phase === 2 ? [0.6, 1.12, 1] : 0.6, opacity: phase === 2 ? 1 : 0 }}
                transition={{ delay: 0.6, duration: 0.45 }}
              >
                VIP
              </m.div>
              <div className="mt-[6%] font-display font-extrabold text-[#0B0B12]" style={{ fontSize: fz(TEXT.price.size) }}>
                15 000 FCFA
              </div>
              <div className="mt-[4%] font-mono font-semibold text-[#6B6B7B]" style={{ fontSize: fz(TEXT.serial.size) }}>
                N° 0042
              </div>
            </div>
          </m.div>
        </m.div>
      </div>

      {!reduce && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setRun((r) => r + 1)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg"
          >
            <RotateCcw className="size-4" aria-hidden />
            Rejouer la transformation
          </button>
        </div>
      )}
    </div>
  );
}
