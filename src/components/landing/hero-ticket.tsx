"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { RotateCcw } from "lucide-react";
import { CODE_UNDER_QR, FOOTER, POSTER_REGION, QR_CARD, STUB, TEXT, TICKET_H, TICKET_W } from "@/lib/ticket-layout";

/** % horizontal / vertical d'une coordonnée du canevas 1920×1080 */
const px = (v: number) => `${(v / TICKET_W) * 100}%`;
const py = (v: number) => `${(v / TICKET_H) * 100}%`;
/** taille de police relative à la largeur du ticket (unités conteneur) */
const fz = (v: number) => `${(v / TICKET_W) * 100}cqw`;
const pct = (v: number, total: number) => Math.round((v / total) * 10000) / 100;
/** `y` de ligne de base → bord haut approximatif d'un texte de taille `size` */
const top = (baseline: number, size: number) => py(baseline - size * 0.8);

/** Affiche de démonstration (fictive), entièrement en CSS : aucun fichier image à charger. */
function DemoPoster() {
  return (
    <div
      className="relative size-full overflow-hidden"
      style={{ background: "radial-gradient(70% 60% at 70% 30%, #FFB547 0%, #FF5C8A 38%, #7C5CFF 70%, #1A1036 100%)", containerType: "inline-size" }}
    >
      <div
        aria-hidden
        className="absolute rounded-full"
        style={{ width: "46%", aspectRatio: "1", right: "10%", top: "12%", background: "radial-gradient(circle at 35% 35%, #FFE3A3, #FFB547 55%, #FF7A59)", boxShadow: "0 0 60px 10px rgb(255 181 71 / .45)" }}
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
          <span>Treichville · Abidjan</span>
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
  // affiche carrée en « contain » dans la zone principale
  const side = POSTER_REGION.h;
  const posterLeft = POSTER_REGION.x + (POSTER_REGION.w - side) / 2;
  const show = phase === 2;
  const fade = (delay: number) => ({ initial: false as const, animate: { opacity: show ? 1 : 0, x: show ? 0 : 12 }, transition: { delay: show ? delay : 0, duration: 0.4 } });

  return (
    <div className="relative mx-auto w-full max-w-[880px]">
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
            {isTicket ? "Ticket 16:9 · QR signé · prêt à imprimer" : "1. Votre affiche, telle quelle"}
          </m.span>
        </AnimatePresence>
      </div>

      <div
        className="relative aspect-[16/9] w-full"
        role="img"
        aria-label="Animation : une affiche carrée devient un ticket de concert en paysage, avec un talon détachable portant un QR code unique, la catégorie VIP et le prix."
      >
        <div
          aria-hidden
          className="absolute -inset-10 transition-opacity duration-700"
          style={{ background: "radial-gradient(closest-side, rgb(255 92 138 / .4), rgb(124 92 255 / .22) 55%, transparent)", opacity: isTicket ? 1 : 0.45 }}
        />
        <m.div
          className="absolute inset-0 overflow-hidden rounded-[2.2cqw] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]"
          style={{ containerType: "inline-size" }}
          initial={false}
          animate={{
            clipPath: isTicket
              ? "inset(0% 0% 0% 0% round 18px)"
              : `inset(${pct(POSTER_REGION.y, TICKET_H)}% ${pct(TICKET_W - posterLeft - side, TICKET_W)}% ${pct(TICKET_H - POSTER_REGION.y - side, TICKET_H)}% ${pct(posterLeft, TICKET_W)}% round 14px)`,
          }}
          transition={{ duration: 0.9, ease }}
        >
          {/* fond « flou » : mêmes couleurs que l'affiche, en dégradés (pas de filter: blur) */}
          <div
            aria-hidden
            className="absolute inset-0"
            style={{ background: "radial-gradient(60% 80% at 40% 30%, #FFB547 0%, #FF5C8A 40%, transparent 75%), radial-gradient(70% 90% at 20% 80%, #7C5CFF 0%, transparent 70%), #2A1240" }}
          />
          <div aria-hidden className="absolute inset-0" style={{ background: "rgba(8,8,14,.55)" }} />

          {/* affiche entière, en contain */}
          <div
            className="absolute overflow-hidden rounded-[1.4cqw] shadow-[0_20px_40px_-10px_rgb(0_0_0/0.6)] ring-1 ring-white/15"
            style={{ left: px(posterLeft), top: py(POSTER_REGION.y), width: px(side), aspectRatio: "1" }}
          >
            <DemoPoster />
          </div>

          {/* talon détachable */}
          <m.div className="absolute inset-y-0" style={{ left: px(STUB.x), width: px(STUB.w) }} initial={false} animate={{ opacity: isTicket ? 1 : 0 }}>
            <div aria-hidden className="absolute inset-0" style={{ background: "rgb(8 8 14 / .5)" }} />
            <span aria-hidden className="absolute -left-[0.1cqw] top-[4%] bottom-[4%] border-l-[0.2cqw] border-dashed border-white/55" />
          </m.div>
          <span aria-hidden className="absolute size-[3.1cqw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-bg" style={{ left: px(STUB.x), top: 0 }} />
          <span aria-hidden className="absolute size-[3.1cqw] -translate-x-1/2 translate-y-1/2 rounded-full bg-bg" style={{ left: px(STUB.x), bottom: 0 }} />

          <m.div className="absolute text-white" style={{ left: px(TEXT.x), width: px(TEXT.maxW), top: top(TEXT.eventName.y, TEXT.eventName.size) }} {...fade(0)}>
            <div className="font-display font-extrabold leading-[1.15]" style={{ fontSize: fz(TEXT.eventName.size) }}>
              Afro Night
            </div>
          </m.div>
          <m.div className="absolute leading-snug text-white/85" style={{ left: px(TEXT.x), width: px(TEXT.maxW), top: top(TEXT.meta.y, TEXT.meta.size), fontSize: fz(TEXT.meta.size) }} {...fade(0.08)}>
            sam. 14 déc. 2026, 21:00
            <br />
            Palais de la Culture, Abidjan
          </m.div>
          <m.svg
            viewBox={`0 0 ${qrSize} ${qrSize}`}
            className="absolute rounded-[1.2cqw] bg-white shadow-lg"
            style={{ left: px(QR_CARD.x), top: py(QR_CARD.y), width: px(QR_CARD.size) }}
            shapeRendering="crispEdges"
            initial={false}
            animate={{ opacity: show ? 1 : 0, scale: show ? 1 : 0.9 }}
            transition={{ delay: show ? 0.2 : 0, duration: 0.4 }}
            aria-hidden
          >
            <path d={qrPath} fill="#0B0B12" />
          </m.svg>
          <m.div
            className="absolute text-center font-mono font-bold text-white"
            style={{ left: px(QR_CARD.x), width: px(QR_CARD.size), top: top(CODE_UNDER_QR.y, CODE_UNDER_QR.size), fontSize: fz(CODE_UNDER_QR.size), letterSpacing: "0.12em" }}
            {...fade(0.3)}
          >
            K7P9Q2XMAB
          </m.div>
          <m.div className="absolute" style={{ left: px(TEXT.x), top: py(TEXT.badge.y) }} {...fade(0.4)}>
            <span className="inline-flex items-center rounded-full bg-[#7C5CFF] font-display font-bold text-white" style={{ fontSize: fz(TEXT.badge.size), padding: "0.5cqw 1cqw" }}>
              VIP
            </span>
          </m.div>
          <m.div className="absolute font-display font-extrabold text-white" style={{ left: px(TEXT.x), top: top(TEXT.price.y, TEXT.price.size), fontSize: fz(TEXT.price.size) }} {...fade(0.5)}>
            15 000 FCFA
          </m.div>
          <m.div className="absolute font-mono font-semibold text-white/80" style={{ left: px(TEXT.x), top: top(TEXT.serial.y, TEXT.serial.size), fontSize: fz(TEXT.serial.size) }} {...fade(0.55)}>
            N° 0042
          </m.div>
          <m.div className="absolute text-white/60" style={{ left: px(TEXT.x), top: top(FOOTER.y, FOOTER.size), fontSize: fz(FOOTER.size) }} {...fade(0.6)}>
            {FOOTER.text}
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
