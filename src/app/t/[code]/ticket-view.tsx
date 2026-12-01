"use client";

import { use, useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import { Ban, Download, OctagonX, QrCode, Share2, SunMedium } from "lucide-react";
import QRCode from "qrcode";
import { Dialog } from "@/components/ui/dialog";
import type { PublicTicketDTO } from "@/types/contracts";
import { useApi } from "@/lib/client/hooks";
import { loadRemoteImage, ticketToPngBlob } from "@/lib/client/ticket-canvas";
import { saveBlob } from "@/lib/client/api";
import { copyText } from "@/lib/client/share";
import { formatEventDate, formatSerial } from "@/lib/format";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { TicketCanvas, type TicketCanvasHandle } from "@/components/ticket/ticket-canvas";

type Bg = Awaited<ReturnType<typeof loadRemoteImage>> | null;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="force-dark relative flex min-h-dvh flex-col bg-bg text-fg">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <header className="relative z-10 flex justify-center px-4 py-3">
        <Logo href="/" />
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-12">{children}</main>
    </div>
  );
}

export function TicketViewSkeleton() {
  return (
    <Shell>
      <div className="skeleton mx-auto mt-4 aspect-[16/9] w-full rounded-2xl" aria-hidden />
    </Shell>
  );
}

function slug(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 40);
}

export function TicketView({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const toast = useToast();
  const { data: t, error, loading, reload } = useApi<PublicTicketDTO>(`/api/tickets/${encodeURIComponent(code)}`);
  const [bg, setBg] = useState<Bg | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [bigQr, setBigQr] = useState(false);
  const canvasRef = useRef<TicketCanvasHandle>(null);
  const bgUrl = t?.event.ticketBgUrl ?? null;
  const hasTicket = !!t;

  useEffect(() => {
    if (!hasTicket) return;
    let alive = true;
    if (bgUrl) {
      loadRemoteImage(bgUrl)
        .then((b) => alive && setBg(b))
        .catch(() => alive && setBg(null));
    } else queueMicrotask(() => alive && setBg(null));
    return () => {
      alive = false;
    };
  }, [bgUrl, hasTicket]);

  if (loading && !t) return <TicketViewSkeleton />;
  if (error || !t) {
    const notFound = error?.status === 404;
    return (
      <Shell>
        <ErrorState
          className="mt-10"
          message={notFound ? "Ticket introuvable. Vérifiez le lien reçu ou contactez l'organisateur." : (error?.message ?? "Ticket indisponible.")}
          onRetry={notFound ? undefined : () => reload()}
        />
      </Shell>
    );
  }

  const fileName = `ticket-${slug(t.event.name)}-${String(t.serial).padStart(4, "0")}.png`;

  async function getPng(): Promise<Blob | null> {
    const c = canvasRef.current?.canvas;
    if (!c) return null;
    try {
      return await ticketToPngBlob(c);
    } catch {
      return null;
    }
  }

  async function download() {
    const blob = await getPng();
    if (!blob) return toast.error("Image pas encore prête. Réessayez dans un instant.");
    saveBlob(blob, fileName);
  }

  async function share() {
    const blob = await getPng();
    const url = window.location.href;
    try {
      if (blob && navigator.canShare?.({ files: [new File([blob], fileName, { type: "image/png" })] })) {
        await navigator.share({ files: [new File([blob], fileName, { type: "image/png" })], title: t!.event.name });
        return;
      }
      if (navigator.share) {
        await navigator.share({ url, title: t!.event.name });
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
    }
    if (await copyText(url)) toast.success("Lien du ticket copié.");
  }

  return (
    <Shell>
      {t.status !== "valid" && (
        <div
          role="alert"
          className={`mb-4 flex items-start gap-3 rounded-2xl px-4 py-3 font-semibold ${t.status === "used" ? "bg-[#C8102E] text-white" : "bg-[#F59E0B] text-[#0B0B12]"}`}
        >
          {t.status === "used" ? <OctagonX className="mt-0.5 size-5 shrink-0" aria-hidden /> : <Ban className="mt-0.5 size-5 shrink-0" aria-hidden />}
          {t.status === "used" ? "Ce ticket a déjà été utilisé à l'entrée." : "Ce ticket a été annulé par l'organisateur. Il sera refusé à l'entrée."}
        </div>
      )}

      <m.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }} className="relative mx-auto w-full">
        <div aria-hidden className="absolute inset-x-0 -inset-y-10 opacity-50" style={{ background: `radial-gradient(closest-side, ${t.color}, transparent)` }} />
        <TicketCanvas
          ref={canvasRef}
          bg={bg}
          onRendered={() => setReady(true)}
          label={`Ticket ${t.typeName} pour ${t.event.name}, ${formatEventDate(t.event.startsAt)}, ${t.event.venue}. ${formatSerial(t.serial)}, code ${t.code}.`}
          eventName={t.event.name}
          startsAt={t.event.startsAt}
          venue={t.event.venue}
          typeName={t.typeName}
          color={t.color}
          price={t.price}
          kind={t.kind}
          serial={t.serial}
          code={t.code}
          qrPayload={t.qrPayload}
          status={t.status}
          className="relative shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)]"
        />
      </m.div>

      {t.status === "valid" && t.qrPayload && (
        <div className="mx-auto mt-5 w-full max-w-md">
          <Button size="xl" block variant="glow" onClick={() => setBigQr(true)}>
            <QrCode className="size-6" aria-hidden />
            Afficher le QR en grand
          </Button>
        </div>
      )}
      <Dialog open={bigQr} onClose={() => setBigQr(false)} title={`${t.typeName} · ${t.event.name}`} description="Présentez cet écran au contrôleur, luminosité au maximum.">
        <canvas
          ref={(c) => {
            if (c && t.qrPayload) void QRCode.toCanvas(c, t.qrPayload, { errorCorrectionLevel: "Q", margin: 3, width: 720, color: { dark: "#0B0B12", light: "#FFFFFF" } });
          }}
          role="img"
          aria-label={`QR code du ticket ${t.code}`}
          className="aspect-square w-full rounded-2xl bg-white"
        />
        <p className="mt-3 text-center font-mono text-2xl font-bold tracking-[0.2em]">{t.code}</p>
      </Dialog>

      {t.buyerName && <p className="mt-5 text-center text-muted">Au nom de <strong className="text-fg">{t.buyerName}</strong></p>}

      <div className="mx-auto mt-6 grid w-full max-w-md grid-cols-2 gap-3">
        <Button size="lg" onClick={download} disabled={!ready}>
          <Download className="size-5" aria-hidden />
          Télécharger
        </Button>
        <Button size="lg" variant="secondary" onClick={share} disabled={!ready}>
          <Share2 className="size-5" aria-hidden />
          Partager
        </Button>
      </div>

      {t.status === "valid" && (
        <p className="mt-6 flex items-start gap-3 rounded-2xl bg-surface px-4 py-3 text-[15px] leading-relaxed text-muted">
          <SunMedium className="mt-0.5 size-5 shrink-0 text-amber" aria-hidden />
          À l&apos;entrée, montrez le QR avec la luminosité au maximum. Ce ticket ne passe qu&apos;une seule fois : ne le partagez pas.
        </p>
      )}
    </Shell>
  );
}
