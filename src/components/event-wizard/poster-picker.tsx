"use client";

import { useRef, useState } from "react";
import { m } from "motion/react";
import { ArrowRight, Camera, ImageUp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { TicketCanvas } from "@/components/ticket/ticket-canvas";
import { composeTicketBackgroundFrom, decodeImage, drawableSize, normalizePosterFrom, releaseDrawable } from "@/lib/client/ticket-canvas";
import type { TicketKind } from "@/types/contracts";
import type { PosterDraft } from "./draft";

const ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 20 * 1024 * 1024;
const SAMPLE_CODE = "K7P9Q2XMAB";

export type PreviewType = { key: string; name: string; kind: TicketKind; price: number | null; color: string };

function aspectLabel(a: number): string {
  if (Math.abs(a - 1) < 0.04) return "carrée";
  if (Math.abs(a - 16 / 9) < 0.04) return "déjà au format 16:9";
  if (a > 1) return "horizontale";
  return "verticale";
}

export function PosterPicker({
  value,
  onChange,
  types,
  eventName,
  startsAt,
  venue,
}: {
  value: PosterDraft | null;
  onChange: (p: PosterDraft | null) => void;
  types: PreviewType[];
  eventName: string;
  startsAt: string;
  venue: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = types.find((t) => t.key === activeKey) ?? types[0];

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    setError(null);
    const isHeic = /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
    if (isHeic) {
      setError("Format HEIC (iPhone) non pris en charge. Faites une capture d'écran de l'affiche, ou choisissez « Le plus compatible » dans Réglages → Appareil photo → Formats.");
      return;
    }
    if (file.type && !ACCEPT.split(",").includes(file.type)) {
      setError("Choisissez une image JPEG, PNG ou WebP.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Image trop lourde (20 Mo maximum). Exportez-la en JPEG plus léger.");
      return;
    }
    setBusy(true);
    let img: Awaited<ReturnType<typeof decodeImage>> | null = null;
    try {
      // UN seul décodage, déjà réduit, réutilisé en séquence pour le fond, l'affiche normalisée et l'aperçu
      img = await decodeImage(file, 2048);
      const { w: pw, h: ph } = drawableSize(img);
      const { blob: background, canvas: bgCanvas } = await composeTicketBackgroundFrom(img);
      const poster = await normalizePosterFrom(img);
      releaseDrawable(img);
      img = null;
      if (value) {
        URL.revokeObjectURL(value.originalUrl);
        URL.revokeObjectURL(value.backgroundUrl);
        releaseDrawable(value.bitmap);
      }
      onChange({
        file,
        poster,
        background,
        bitmap: bgCanvas,
        aspect: pw / ph,
        originalUrl: URL.createObjectURL(poster),
        backgroundUrl: URL.createObjectURL(background),
      });
    } catch (e) {
      releaseDrawable(img);
      const msg = e instanceof Error ? e.message : "";
      setError(/[éèàç]|^Image|^Impossible|^Mémoire/.test(msg) ? msg : "Impossible de lire cette image. Essayez un autre fichier JPEG ou PNG.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
      if (camRef.current) camRef.current.value = "";
    }
  }

  const inputs = (
    <>
      <input ref={fileRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => handleFile(e.target.files?.[0])} />
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
    </>
  );

  if (!value || busy) {
    return (
      <div>
        {inputs}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "relative flex flex-col items-center rounded-[28px] border-2 border-dashed px-6 py-10 text-center transition-colors",
            dragging ? "border-accent bg-[rgb(124_92_255/0.08)]" : "border-line-strong bg-surface-2/50",
          )}
        >
          {busy ? (
            <div className="flex flex-col items-center gap-4 py-6" role="status">
              <div className="relative h-40 w-[90px] overflow-hidden rounded-xl bg-surface-3">
                <div className="skeleton absolute inset-0" />
                <div className="absolute inset-x-2 bottom-2 h-12 rounded-md bg-white/80" />
              </div>
              <p className="font-medium">Composition de votre ticket 16:9…</p>
            </div>
          ) : (
            <>
              <div className="inline-flex size-16 items-center justify-center rounded-2xl bg-surface-3 text-accent">
                <ImageUp className="size-8" aria-hidden />
              </div>
              <p className="mt-4 font-display text-lg font-bold">Ajoutez votre affiche</p>
              <p className="mt-1 max-w-xs text-[15px] text-muted">
                Carrée, verticale ou horizontale : nous la mettons au format ticket. JPEG, PNG ou WebP.
              </p>
              <p className="mt-1 hidden text-sm text-subtle sm:block">Glissez-déposez l&apos;image ici, ou :</p>
              <div className="mt-6 flex w-full max-w-sm flex-col gap-3 sm:flex-row">
                <Button size="lg" className="flex-1" onClick={() => fileRef.current?.click()}>
                  <ImageUp className="size-5" aria-hidden />
                  Choisir une image
                </Button>
                <Button size="lg" variant="secondary" className="flex-1" onClick={() => camRef.current?.click()}>
                  <Camera className="size-5" aria-hidden />
                  Prendre en photo
                </Button>
              </div>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-4 rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    );
  }

  const isNative169 = Math.abs(value.aspect - 16 / 9) < 0.04;

  return (
    <div className="flex flex-col gap-8">
      {inputs}
      {!isNative169 && (
        <section aria-labelledby="avant-apres">
          <h3 id="avant-apres" className="font-display text-base font-bold">
            Avant / après
          </h3>
          <p className="mt-1 text-sm text-muted">
            Votre affiche est {aspectLabel(value.aspect)} : nous l&apos;avons posée entière sur un fond flou de la même image, au
            format ticket paysage 16:9. Rien n&apos;est coupé.
          </p>
          <div className="mt-4 grid grid-cols-1 items-center gap-3 sm:grid-cols-[1fr_auto_1.6fr] sm:gap-4">
            <figure className="flex flex-col items-center">
              <div className="flex aspect-[16/9] w-full items-center justify-center rounded-2xl bg-surface-2 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:) */}
                <img src={value.originalUrl} alt="Votre affiche d'origine" className="max-h-full max-w-full rounded-lg object-contain shadow-lg" />
              </div>
              <figcaption className="mt-2 text-xs font-semibold uppercase tracking-wider text-subtle">Avant</figcaption>
            </figure>
            <m.div className="flex justify-center" initial={{ x: -6, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.2 }}>
              <ArrowRight className="size-6 rotate-90 text-accent sm:rotate-0" aria-hidden />
            </m.div>
            <figure className="flex flex-col items-center">
              <m.div
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.3, duration: 0.4 }}
                className="aspect-[16/9] w-full overflow-hidden rounded-2xl shadow-lg"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:) */}
                <img src={value.backgroundUrl} alt="Fond du ticket au format 16:9" className="size-full object-cover" />
              </m.div>
              <figcaption className="mt-2 text-xs font-semibold uppercase tracking-wider text-accent">Après · 16:9</figcaption>
            </figure>
          </div>
        </section>
      )}

      <section aria-labelledby="apercu" className="flex flex-col gap-4">
        <div className="w-full">
          <TicketCanvas
            bg={value.bitmap}
            scale={0.5}
            label={`Aperçu du ticket ${active?.name ?? ""} pour ${eventName}`}
            eventName={eventName || "Nom de l'événement"}
            startsAt={startsAt}
            venue={venue || "Lieu"}
            typeName={active?.name || "Standard"}
            color={active?.color ?? "#7C5CFF"}
            price={active?.price ?? null}
            kind={active?.kind ?? "paid"}
            serial={1}
            code={SAMPLE_CODE}
            qrPayload={`MS1.${SAMPLE_CODE}.APERCU-EXEMPLE`}
            className="shadow-[0_30px_60px_-20px_rgb(0_0_0/0.7)]"
          />
        </div>
        <div className="order-first">
          <h3 id="apercu" className="font-display text-base font-bold">
            Aperçu en direct
          </h3>
          <p className="mt-1 text-sm text-muted">Le QR affiché est un exemple : chaque vrai ticket aura le sien, unique et signé.</p>
          {types.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Catégorie à prévisualiser">
              {types.map((t) => {
                const on = t.key === active?.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setActiveKey(t.key)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors",
                      on ? "border-transparent bg-cta text-cta-fg" : "border-line-strong text-muted hover:text-fg",
                    )}
                  >
                    <span className="size-3 rounded-full ring-1 ring-inset ring-black/20" style={{ background: t.color }} aria-hidden />
                    {t.name || "Sans nom"}
                  </button>
                );
              })}
            </div>
          )}
          <Button variant="secondary" className="mt-6" onClick={() => fileRef.current?.click()}>
            <RefreshCw className="size-4" aria-hidden />
            Changer d&apos;affiche
          </Button>
          {error && (
            <p role="alert" className="mt-4 rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
              {error}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
