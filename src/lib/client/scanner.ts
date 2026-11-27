"use client";

import type QrScannerType from "qr-scanner";

/**
 * Enveloppe de `qr-scanner` : caméra arrière, scan continu, lampe torche.
 * La bibliothèque est chargée à la demande (aucun poids sur les autres pages).
 */

export type CameraError = "denied" | "no-camera" | "insecure" | "unknown";

export type ScannerHandle = {
  stop: () => void;
  destroy: () => void;
  start: () => Promise<void>;
  hasFlash: () => Promise<boolean>;
  toggleFlash: () => Promise<boolean>;
};

export function classifyCameraError(e: unknown): CameraError {
  if (typeof window !== "undefined" && !window.isSecureContext) return "insecure";
  const name = e instanceof DOMException ? e.name : typeof e === "string" ? e : (e as Error)?.name ?? "";
  const msg = String((e as Error)?.message ?? e ?? "");
  if (/NotAllowed|Permission|denied/i.test(name + msg)) return "denied";
  if (/NotFound|no camera|Overconstrained|DevicesNotFound/i.test(name + msg)) return "no-camera";
  return "unknown";
}

export const CAMERA_ERROR_TEXT: Record<CameraError, { title: string; body: string }> = {
  denied: {
    title: "Accès à la caméra refusé",
    body: "Autorisez la caméra pour ce site : touchez le cadenas à côté de l'adresse, puis « Autorisations » → « Caméra » → « Autoriser ». Vous pouvez aussi saisir les codes à la main.",
  },
  "no-camera": {
    title: "Aucune caméra détectée",
    body: "Cet appareil n'a pas de caméra disponible. Utilisez la saisie manuelle du code imprimé sous le QR.",
  },
  insecure: {
    title: "Connexion non sécurisée",
    body: "La caméra n'est disponible que sur une adresse https. Ouvrez MollyScan depuis son lien officiel.",
  },
  unknown: {
    title: "Caméra indisponible",
    body: "La caméra n'a pas pu démarrer. Fermez les autres applications qui l'utilisent puis réessayez.",
  },
};

export async function createScanner(
  video: HTMLVideoElement,
  onDecode: (data: string) => void,
): Promise<ScannerHandle> {
  const { default: QrScanner } = (await import("qr-scanner")) as { default: typeof QrScannerType };
  const scanner = new QrScanner(video, (r) => onDecode(r.data), {
    preferredCamera: "environment",
    maxScansPerSecond: 10,
    highlightScanRegion: false,
    highlightCodeOutline: false,
    returnDetailedScanResult: true,
    onDecodeError: () => {
      /* aucune détection sur cette image : normal */
    },
  });
  scanner.setInversionMode("both"); // QR clairs sur fond sombre aussi
  return {
    start: () => scanner.start(),
    stop: () => scanner.stop(),
    destroy: () => scanner.destroy(),
    hasFlash: () => scanner.hasFlash().catch(() => false),
    toggleFlash: async () => {
      await scanner.toggleFlash();
      return scanner.isFlashOn();
    },
  };
}

/** Garde l'écran allumé pendant le contrôle (si le navigateur le permet). */
export async function requestWakeLock(): Promise<{ release: () => void } | null> {
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!wl) return null;
    const sentinel = await wl.request("screen");
    return { release: () => void sentinel.release().catch(() => {}) };
  } catch {
    return null;
  }
}
