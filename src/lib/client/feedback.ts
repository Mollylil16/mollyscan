"use client";

/**
 * Retour sonore et haptique du scanneur, sans fichier audio (Web Audio).
 * - ok      : deux notes montantes, brèves et claires
 * - error   : buzz grave (déjà utilisé, faux ticket)
 * - warning : deux notes descendantes (autre événement, annulé)
 * - neutral : clic discret (pas de réseau)
 */

export type FeedbackKind = "ok" | "error" | "warning" | "neutral";

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }
  return ctx;
}

/** À appeler dans un geste utilisateur (clic) pour autoriser le son sur mobile. */
export function unlockAudio() {
  const c = getCtx();
  if (c && c.state === "suspended") void c.resume();
  if (c) {
    // son muet : finit de « réveiller » la sortie audio sur iOS
    const o = c.createOscillator();
    const g = c.createGain();
    g.gain.value = 0;
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + 0.01);
  }
}

function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, vol: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(c.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

export function playFeedback(kind: FeedbackKind, sound = true) {
  if (sound) {
    const c = getCtx();
    if (c) {
      if (c.state === "suspended") void c.resume();
      const t = c.currentTime + 0.01;
      if (kind === "ok") {
        tone(c, 880, t, 0.09, "sine", 0.35);
        tone(c, 1320, t + 0.09, 0.14, "sine", 0.35);
      } else if (kind === "error") {
        tone(c, 180, t, 0.42, "square", 0.22);
      } else if (kind === "warning") {
        tone(c, 660, t, 0.12, "triangle", 0.3);
        tone(c, 440, t + 0.14, 0.2, "triangle", 0.3);
      } else {
        tone(c, 520, t, 0.06, "sine", 0.15);
      }
    }
  }
  try {
    if ("vibrate" in navigator) {
      navigator.vibrate(kind === "ok" ? 70 : kind === "error" ? [220, 90, 220] : kind === "warning" ? [120, 80, 120] : 30);
    }
  } catch {
    /* vibration non disponible */
  }
}
