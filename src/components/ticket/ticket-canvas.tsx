"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { renderTicket, type RenderTicketOptions } from "@/lib/client/ticket-canvas";
import { ticketGeometry } from "@/lib/ticket-layout";
import { cn } from "@/components/ui/cn";

export type TicketCanvasHandle = { canvas: HTMLCanvasElement | null };

/**
 * Affiche un ticket 16:9 (paysage) rendu sur canevas. Le rendu est relancé quand une option change ;
 * un squelette au bon ratio occupe la place pendant le premier dessin.
 */
export const TicketCanvas = forwardRef<
  TicketCanvasHandle,
  Omit<RenderTicketOptions, "bg"> & { bg: RenderTicketOptions["bg"] | undefined; className?: string; label: string; onRendered?: () => void }
>(function TicketCanvas({ className, label, onRendered, ...opts }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useImperativeHandle(ref, () => ({
    get canvas() {
      return canvasRef.current;
    },
  }));

  const { bg, eventName, startsAt, venue, typeName, color, price, serial, code, qrPayload, kind, status, scale, bgAspect } = opts;
  const g = ticketGeometry(bgAspect ?? null);
  const onRenderedRef = useRef(onRendered);
  useEffect(() => {
    onRenderedRef.current = onRendered;
  });

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || bg === undefined) return;
    let cancelled = false;
    // rendu hors écran puis copie : évite un canevas à moitié dessiné
    const off = document.createElement("canvas");
    renderTicket(off, { bg, eventName, startsAt, venue, typeName, color, price, serial, code, qrPayload, kind, status, scale, bgAspect })
      .then(() => {
        if (cancelled) return;
        c.width = off.width;
        c.height = off.height;
        c.getContext("2d")!.drawImage(off, 0, 0);
        setDrawn(true);
        onRenderedRef.current?.();
      })
      .catch(() => {
        /* rendu impossible : le squelette reste affiché */
      });
    return () => {
      cancelled = true;
    };
  }, [bg, eventName, startsAt, venue, typeName, color, price, serial, code, qrPayload, kind, status, scale, bgAspect]);

  return (
    <div className={cn("relative w-full overflow-hidden rounded-[14px] bg-surface-2", className)} style={{ aspectRatio: `${g.w} / ${g.h}` }}>
      {!drawn && <div aria-hidden className="skeleton absolute inset-0" />}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        className={cn("absolute inset-0 size-full transition-opacity duration-300", drawn ? "opacity-100" : "opacity-0")}
      />
    </div>
  );
});
