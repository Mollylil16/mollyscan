"use client";

import { useState } from "react";
import { formatTime } from "@/lib/format";

type Bucket = { bucket: string; count: number };

const W = 640;
const H = 200;
const PAD = { l: 34, r: 8, t: 26, b: 26 };

/** Entrées par tranche de 15 min : barres SVG maison, une seule teinte, info-bulle au survol / toucher. */
export function AffluenceChart({ data }: { data: Bucket[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const rows = [...data].sort((a, b) => a.bucket.localeCompare(b.bucket));
  if (rows.length === 0) {
    return <p className="flex h-40 items-center justify-center rounded-2xl bg-surface-2 text-center text-sm text-muted">Les entrées apparaîtront ici dès le premier scan.</p>;
  }
  const max = Math.max(1, ...rows.map((r) => r.count));
  const niceMax = max <= 5 ? 5 : Math.ceil(max / 5) * 5;
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const slot = innerW / rows.length;
  const barW = Math.max(2, Math.min(28, slot - 2));
  const peak = rows.reduce((best, r, i) => (r.count > rows[best].count ? i : best), 0);
  const labelEvery = Math.max(1, Math.ceil(rows.length / 6));
  const active = hover ?? null;

  return (
    <figure>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full overflow-visible"
          role="img"
          aria-label={`Entrées par quart d'heure. Pic à ${formatTime(rows[peak].bucket)} avec ${rows[peak].count} entrées.`}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => {
            const y = PAD.t + innerH * (1 - f);
            return (
              <g key={f}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
                <text x={PAD.l - 6} y={y + 4} textAnchor="end" fontSize={11} fill="var(--subtle)" className="tabular">
                  {Math.round(niceMax * f)}
                </text>
              </g>
            );
          })}
          {rows.map((r, i) => {
            const h = (r.count / niceMax) * innerH;
            const x = PAD.l + i * slot + (slot - barW) / 2;
            const y = PAD.t + innerH - h;
            const rr = Math.min(4, barW / 2, h);
            return (
              <g key={r.bucket}>
                <path
                  d={h <= 0 ? "" : `M${x},${PAD.t + innerH} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + barW - rr} Q${x + barW},${y} ${x + barW},${y + rr} V${PAD.t + innerH} Z`}
                  fill={active === null || active === i ? "#7C5CFF" : "rgb(124 92 255 / 0.35)"}
                />
                {/* zone de survol plus large que la barre */}
                <rect
                  x={PAD.l + i * slot}
                  y={PAD.t}
                  width={slot}
                  height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(i)}
                >
                  <title>{`${formatTime(r.bucket)} : ${r.count} entrée${r.count > 1 ? "s" : ""}`}</title>
                </rect>
                {i % labelEvery === 0 && (
                  <text x={PAD.l + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--subtle)">
                    {formatTime(r.bucket)}
                  </text>
                )}
              </g>
            );
          })}
          {/* annotation du pic */}
          {(() => {
            const r = rows[peak];
            const x = PAD.l + peak * slot + slot / 2;
            const y = PAD.t + innerH - (r.count / niceMax) * innerH;
            return (
              <text x={Math.min(Math.max(x, PAD.l + 40), W - 50)} y={y - 8} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--fg)">
                Pic · {r.count}
              </text>
            );
          })()}
        </svg>
        {active !== null && (
          <div className="pointer-events-none absolute right-0 top-0 rounded-xl border border-line-strong bg-surface-2 px-3 py-1.5 text-sm shadow-lg" aria-hidden>
            <span className="text-muted">{formatTime(rows[active].bucket)}</span>{" "}
            <strong className="tabular">{rows[active].count}</strong> entrée{rows[active].count > 1 ? "s" : ""}
          </div>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted hover:text-fg">Voir les valeurs</summary>
        <table className="mt-1 w-full max-w-xs text-left">
          <thead>
            <tr className="text-subtle">
              <th className="py-1 font-medium">Tranche</th>
              <th className="py-1 text-right font-medium">Entrées</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.bucket} className="border-t border-line">
                <td className="py-1">{formatTime(r.bucket)}</td>
                <td className="py-1 text-right tabular">{r.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
