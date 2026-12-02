"use client";

import { useRef, useState } from "react";
import { ImagePlus, RefreshCw, Trash2 } from "lucide-react";
import type { TicketKind } from "@/types/contracts";
import { composeCreativeBackgroundFrom, decodeImage, normalizePosterFrom, releaseDrawable } from "@/lib/client/ticket-canvas";
import { Button } from "@/components/ui/button";
import { TicketCanvas } from "@/components/ticket/ticket-canvas";

/** Champs de créa par catégorie (optionnels dans les DTO tant que le backend ne les renvoie pas tous). */
export type CreaFields = { posterUrl?: string | null; ticketBgUrl?: string | null; bgAspect?: number | null };
export const creaOf = (x: unknown): CreaFields => (x ?? {}) as CreaFields;

export type CreaDraft = {
  poster: Blob;
  background: Blob;
  /** fond déjà composé, réutilisé pour l'aperçu */
  bitmap: HTMLCanvasElement;
  bgAspect: number;
};

const ACCEPT = "image/jpeg,image/png,image/webp";

/** Décode UNE fois, compose le fond « créa » (créa nette + talon flouté) et l'affiche normalisée. */
export async function buildCreative(file: File): Promise<CreaDraft> {
  if (/heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name)) {
    throw new Error("Format HEIC non pris en charge : exportez la créa en JPEG ou PNG.");
  }
  if (file.size > 20 * 1024 * 1024) throw new Error("Image trop lourde (20 Mo maximum).");
  const img = await decodeImage(file, 2400);
  try {
    const { blob: background, canvas, bgAspect } = await composeCreativeBackgroundFrom(img);
    const poster = await normalizePosterFrom(img);
    return { poster, background, bitmap: canvas, bgAspect };
  } finally {
    releaseDrawable(img);
  }
}

export function CreativePicker({
  value,
  onChange,
  preview,
}: {
  value: CreaDraft | null;
  onChange: (c: CreaDraft | null) => void;
  preview: { eventName: string; startsAt: string; venue: string; typeName: string; color: string; price: number | null; kind: TicketKind };
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const c = await buildCreative(file);
      if (value) releaseDrawable(value.bitmap);
      onChange(c);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Impossible de lire cette image.");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }

  return (
    <div>
      <input ref={ref} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
      {value ? (
        <div className="space-y-3">
          <TicketCanvas
            bg={value.bitmap}
            bgAspect={value.bgAspect}
            scale={0.45}
            label={`Aperçu du ticket ${preview.typeName} avec sa créa`}
            eventName={preview.eventName || "Nom de l'événement"}
            startsAt={preview.startsAt}
            venue={preview.venue || "Lieu"}
            typeName={preview.typeName || "Catégorie"}
            color={preview.color}
            price={preview.price}
            kind={preview.kind}
            serial={1}
            code="K7P9Q2XMAB"
            qrPayload="MS1.K7P9Q2XMAB.APERCU-EXEMPLE"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => ref.current?.click()} loading={busy}>
              <RefreshCw className="size-4" aria-hidden />
              Changer
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                releaseDrawable(value.bitmap);
                onChange(null);
              }}
            >
              <Trash2 className="size-4" aria-hidden />
              Retirer
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" block onClick={() => ref.current?.click()} loading={busy}>
          <ImagePlus className="size-5" aria-hidden />
          Ajouter la créa de cette catégorie
        </Button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
