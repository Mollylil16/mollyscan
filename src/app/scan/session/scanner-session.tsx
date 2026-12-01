"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { m } from "motion/react";
import {
  Banknote,
  CameraOff,
  Flashlight,
  FlashlightOff,
  History,
  Keyboard,
  LogOut,
  ScanLine,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import type { ScanInput, ScanResponseDTO, ScanSource, ScannerSessionDTO } from "@/types/contracts";
import { uuid } from "@/lib/client/ids";
import { api, ApiClientError } from "@/lib/client/api";
import { playFeedback, unlockAudio, type FeedbackKind } from "@/lib/client/feedback";
import { useOnline, useVisiblePolling } from "@/lib/client/hooks";
import {
  CAMERA_ERROR_TEXT,
  classifyCameraError,
  createScanner,
  requestWakeLock,
  type CameraError,
  type ScannerHandle,
} from "@/lib/client/scanner";
import { formatEventDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import { ResultOverlay, type ScanDisplay, type ScanDisplayBody } from "./result-overlay";
import { HistoryPanel } from "./history-panel";
import { ManualPanel } from "./manual-panel";
import { SellPanel } from "./sell-panel";

type Tab = "scan" | "manual" | "history" | "sell";

const DEDUPE_MS = 3000;
const SHOW_MS: Record<string, number> = { ok: 1500, error: 2200, network: 2500 };
const nf = new Intl.NumberFormat("fr-FR");

function feedbackFor(res: ScanResponseDTO): FeedbackKind {
  if (res.result === "ok") return "ok";
  if (res.result === "already_used" || res.result === "invalid") return "error";
  return "warning";
}

export function ScannerSession() {
  const router = useRouter();
  const online = useOnline();
  const [session, setSession] = useState<ScannerSessionDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ issued: number; scanned: number } | null>(null);
  const [started, setStarted] = useState(false);
  const [tab, setTab] = useState<Tab>("scan");
  const [camError, setCamError] = useState<CameraError | null>(null);
  const [camReady, setCamReady] = useState(false);
  const [camRetry, setCamRetry] = useState(0);
  const [hasFlash, setHasFlash] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [sound, setSound] = useState(true);
  const [display, setDisplay] = useState<ScanDisplay | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<ScannerHandle | null>(null);
  const busy = useRef(false);
  const seen = useRef(new Map<string, number>());
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const displaySeq = useRef(0);
  const soundRef = useRef(sound);
  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  const expired = useCallback(() => router.replace("/scan?expire=1"), [router]);

  // ------------------------------------------------------------ session
  const loadSession = useCallback(async () => {
    try {
      const s = await api<ScannerSessionDTO>("/api/scanner/me", { timeoutMs: 12000 });
      setSession(s);
      setProgress(s.progress);
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiClientError && (e.status === 401 || e.status === 403)) return expired();
      setLoadError(e instanceof ApiClientError ? e.message : "Impossible de charger la session.");
    }
  }, [expired]);

  useEffect(() => {
    let alive = true;
    api<ScannerSessionDTO>("/api/scanner/me", { timeoutMs: 12000 })
      .then((s) => {
        if (!alive) return;
        setSession(s);
        setProgress(s.progress);
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiClientError && (e.status === 401 || e.status === 403)) expired();
        else setLoadError(e instanceof ApiClientError ? e.message : "Impossible de charger la session.");
      });
    return () => {
      alive = false;
    };
  }, [expired]);

  // progression des autres portails : rafraîchie toutes les 30 s quand l'écran est visible
  useVisiblePolling(() => {
    if (!busy.current) void loadSession();
  }, 30_000, started);

  // ------------------------------------------------------------ affichage du résultat
  const dismiss = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setDisplay(null);
    busy.current = false;
  }, []);

  const show = useCallback(
    (d: ScanDisplayBody, ms: number) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      setDisplay({ ...d, id: ++displaySeq.current });
      hideTimer.current = setTimeout(dismiss, ms);
    },
    [dismiss],
  );

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

  // ------------------------------------------------------------ validation d'un scan
  /**
   * Charges utiles dont la dernière requête a échoué (réseau / serveur) → attemptId à renvoyer à
   * l'identique au prochain essai. Le serveur seul décide si ce rejeu correspond à une validation
   * déjà faite (replayed) : le client n'affiche vert QUE si le serveur répond « ok ».
   */
  const pendingAttempts = useRef(new Map<string, string>());

  const process = useCallback(
    async (payload: string, source: ScanSource) => {
      busy.current = true;
      const attemptId = pendingAttempts.current.get(payload) ?? uuid();
      setDisplay({ kind: "pending", id: ++displaySeq.current });
      try {
        const body: ScanInput = { payload, source, attemptId };
        const res = await api<ScanResponseDTO>("/api/scanner/scan", { body, timeoutMs: 9000 });
        // réponse définitive : la prochaine lecture de ce QR sera une nouvelle tentative
        pendingAttempts.current.delete(payload);
        setProgress(res.progress);
        playFeedback(feedbackFor(res), soundRef.current);
        show({ kind: "result", res, manual: source === "manual" }, res.result === "ok" ? SHOW_MS.ok : SHOW_MS.error);
      } catch (e) {
        if (e instanceof ApiClientError && (e.status === 401 || e.status === 403)) {
          busy.current = false;
          setDisplay(null);
          return expired();
        }
        // la requête a échoué : on n'affiche JAMAIS « valide » ; le nouvel essai réutilisera ce même attemptId
        pendingAttempts.current.set(payload, attemptId);
        if (pendingAttempts.current.size > 200) pendingAttempts.current.clear();
        playFeedback("neutral", soundRef.current);
        if (e instanceof ApiClientError && e.isNetwork) show({ kind: "network" }, SHOW_MS.network);
        else show({ kind: "server", message: e instanceof ApiClientError ? e.message : "Erreur inattendue." }, SHOW_MS.network);
      }
    },
    [expired, show],
  );

  const onDecode = useCallback(
    (raw: string) => {
      const payload = raw.trim();
      if (!payload) return;
      const now = Date.now();
      const isRetry = pendingAttempts.current.has(payload);
      const prev = seen.current.get(payload);
      // fenêtre glissante : tant que le même QR reste devant la caméra, on l'ignore
      // (sauf s'il attend un nouvel essai après une erreur)
      if (!isRetry) seen.current.set(payload, now);
      if (busy.current) return;
      if (!isRetry && prev !== undefined && now - prev < DEDUPE_MS) return;
      seen.current.set(payload, now);
      if (seen.current.size > 500) seen.current.clear();
      void process(payload, "camera");
    },
    [process],
  );
  const onDecodeRef = useRef(onDecode);
  useEffect(() => {
    onDecodeRef.current = onDecode;
  }, [onDecode]);

  // ------------------------------------------------------------ caméra
  /** coupe toutes les pistes encore attachées à un <video> (qr-scanner peut en laisser en cas de course) */
  function releaseVideo(video: HTMLVideoElement | null) {
    if (!video) return;
    const stream = video.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }

  // chaque (re)montage de la caméra utilise un <video> neuf (clé) : aucune instance précédente ne peut le reprendre
  const camKey = `${tab}-${started}-${camRetry}`;

  useEffect(() => {
    if (!started || tab !== "scan") return;
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let handle: ScannerHandle | null = null;
    // par sécurité : détruit une instance qui aurait survécu
    scannerRef.current?.destroy();
    scannerRef.current = null;
    createScanner(video, (d) => onDecodeRef.current(d))
      .then(async (h) => {
        if (cancelled) {
          h.destroy();
          releaseVideo(video);
          return;
        }
        handle = h;
        scannerRef.current = h;
        await h.start();
        if (cancelled) return;
        setCamError(null);
        setCamReady(true);
        setHasFlash(await h.hasFlash());
      })
      .catch((e) => {
        if (!cancelled) setCamError(classifyCameraError(e));
      });
    return () => {
      cancelled = true;
      handle?.destroy();
      if (scannerRef.current === handle) scannerRef.current = null;
      releaseVideo(video);
      setCamReady(false);
      setFlashOn(false);
    };
  }, [started, tab, camRetry]);

  // écran toujours allumé pendant le contrôle
  useEffect(() => {
    if (!started) return;
    let lock: { release: () => void } | null = null;
    let alive = true;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      lock?.release();
      const l = await requestWakeLock();
      if (alive) lock = l;
      else l?.release();
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", acquire);
      lock?.release();
    };
  }, [started]);

  async function toggleFlash() {
    const h = scannerRef.current;
    if (!h) return;
    try {
      setFlashOn(await h.toggleFlash());
    } catch {
      setHasFlash(false);
    }
  }

  async function logout() {
    await api("/api/scanner/logout", { method: "POST", body: {} }).catch(() => {});
    router.replace("/scan");
  }

  // ------------------------------------------------------------ rendu
  if (!session) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-4">
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void loadSession()} />
        ) : (
          <div className="flex flex-col items-center gap-3 text-muted" role="status">
            <span className="size-9 animate-spin-slow rounded-full border-2 border-line-strong border-t-accent" aria-hidden />
            Ouverture de la session…
          </div>
        )}
      </div>
    );
  }

  const p = progress ?? session.progress;
  const canSell = session.sellableTypes.length > 0;
  const tabs: { id: Tab; label: string; icon: typeof ScanLine }[] = [
    { id: "scan", label: "Scanner", icon: ScanLine },
    { id: "manual", label: "Code", icon: Keyboard },
    { id: "history", label: "Historique", icon: History },
    ...(canSell ? [{ id: "sell" as Tab, label: "Vendre", icon: Banknote }] : []),
  ];

  return (
    <div className="fixed inset-0 flex flex-col bg-black text-white">
      {/* en-tête : événement + compteur toujours visibles */}
      <header className="relative z-20 bg-gradient-to-b from-black via-black/85 to-transparent px-4 pb-4 pt-[max(10px,env(safe-area-inset-top))]">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 pt-1">
            <p className="truncate font-display text-[15px] font-bold leading-tight">{session.event.name}</p>
            <p className="truncate text-[13px] text-white/70">{session.scanner.label}</p>
          </div>
          {tab === "scan" && hasFlash && (
            <button
              type="button"
              onClick={toggleFlash}
              aria-pressed={flashOn}
              aria-label={flashOn ? "Éteindre la lampe" : "Allumer la lampe"}
              className={cn("inline-flex size-11 items-center justify-center rounded-full", flashOn ? "bg-amber text-black" : "bg-white/12 hover:bg-white/20")}
            >
              {flashOn ? <Flashlight className="size-5" aria-hidden /> : <FlashlightOff className="size-5" aria-hidden />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSound((s) => !s)}
            aria-pressed={sound}
            aria-label={sound ? "Couper le son" : "Activer le son"}
            className="inline-flex size-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/20"
          >
            {sound ? <Volume2 className="size-5" aria-hidden /> : <VolumeX className="size-5" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            aria-label="Se déconnecter"
            className="inline-flex size-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/20"
          >
            <LogOut className="size-5" aria-hidden />
          </button>
        </div>
        <div className="mt-3 flex items-center gap-3" aria-live="polite">
          <p className="shrink-0 font-mono text-2xl font-bold tabular">
            {nf.format(p.scanned)}
            <span className="text-white/60"> / {nf.format(p.issued)}</span>
          </p>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15" aria-hidden>
            <div className="h-full rounded-full bg-signature transition-[width] duration-500" style={{ width: `${p.issued ? (p.scanned / p.issued) * 100 : 0}%` }} />
          </div>
          <span className="sr-only">
            {p.scanned} entrées sur {p.issued} tickets
          </span>
        </div>
        {!online && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-[#3A2A0A] px-3 py-2 text-sm font-semibold text-amber" role="status">
            <WifiOff className="size-4 shrink-0" aria-hidden />
            Hors ligne : les scans ne peuvent pas être validés.
          </p>
        )}
      </header>

      {/* contenu */}
      <div className="relative -mt-24 flex-1 overflow-hidden">
        {/* caméra (montée en permanence, active seulement sur l'onglet Scanner) */}
        <video
          key={camKey}
          ref={videoRef}
          className={cn("absolute inset-0 size-full object-cover", tab !== "scan" && "hidden")}
          playsInline
          muted
          aria-hidden
        />

        {tab === "scan" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pt-20">
            {!started ? (
              <m.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mx-4 w-full max-w-sm rounded-3xl bg-surface p-6 text-center text-fg">
                <ScanLine className="mx-auto size-10 text-accent" aria-hidden />
                <h1 className="mt-3 font-display text-xl font-bold">Prêt à contrôler</h1>
                <p className="mt-1 text-sm text-muted">{formatEventDate(session.event.startsAt)}</p>
                <p className="mt-3 text-[15px] leading-relaxed text-muted">
                  Vert : laissez entrer. Rouge ou orange : refusez et appelez un responsable si besoin.
                </p>
                <Button
                  size="xl"
                  block
                  className="mt-6"
                  onClick={() => {
                    unlockAudio();
                    setStarted(true);
                  }}
                >
                  Activer la caméra
                </Button>
              </m.div>
            ) : camError ? (
              <div className="mx-4 w-full max-w-sm rounded-3xl bg-surface p-6 text-center text-fg" role="alert">
                <CameraOff className="mx-auto size-10 text-danger" aria-hidden />
                <h2 className="mt-3 font-display text-lg font-bold">{CAMERA_ERROR_TEXT[camError].title}</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{CAMERA_ERROR_TEXT[camError].body}</p>
                <div className="mt-5 flex flex-col gap-3">
                  <Button
                    size="lg"
                    onClick={() => {
                      setCamError(null);
                      setCamRetry((n) => n + 1);
                    }}
                  >
                    Réessayer
                  </Button>
                  <Button size="lg" variant="secondary" onClick={() => setTab("manual")}>
                    Saisir un code à la main
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div
                  className="relative aspect-square w-[min(72vw,320px)] rounded-[28px] shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
                  style={{ ["--scan-h" as string]: "min(72vw, 320px)" }}
                  aria-hidden
                >
                  {["left-0 top-0 border-l-4 border-t-4 rounded-tl-[28px]", "right-0 top-0 border-r-4 border-t-4 rounded-tr-[28px]", "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-[28px]", "bottom-0 right-0 border-b-4 border-r-4 rounded-br-[28px]"].map((c) => (
                    <span key={c} className={cn("absolute size-12 border-white", c)} />
                  ))}
                  {camReady && !display && (
                    <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-signature shadow-[0_0_16px_2px_rgb(255_92_138/0.7)] [animation:ms-scanline_2.4s_ease-in-out_infinite]" />
                  )}
                </div>
                <p className="mt-6 rounded-full bg-black/60 px-4 py-2 text-[15px] font-medium">
                  {camReady ? "Placez le QR code dans le cadre" : "Ouverture de la caméra…"}
                </p>
              </>
            )}
          </div>
        )}

        {tab !== "scan" && (
          <div className="force-dark absolute inset-0 overflow-y-auto bg-bg pt-24 text-fg">
            {tab === "manual" && <ManualPanel busy={display?.kind === "pending"} onSubmit={(c) => !busy.current && void process(c, "manual")} />}
            {tab === "history" && <HistoryPanel />}
            {tab === "sell" && canSell && <SellPanel session={session} onSold={() => void loadSession()} onExpired={expired} />}
          </div>
        )}
      </div>

      {/* navigation */}
      <nav className="relative z-20 border-t border-white/10 bg-black pb-[env(safe-area-inset-bottom)]" aria-label="Modes du scanneur">
        <ul className="mx-auto flex max-w-lg">
          {tabs.map((t) => {
            const on = tab === t.id;
            return (
              <li key={t.id} className="flex-1">
                <button
                  type="button"
                  onClick={() => setTab(t.id)}
                  aria-current={on ? "page" : undefined}
                  className={cn("flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs font-semibold", on ? "text-white" : "text-white/60")}
                >
                  <span className={cn("inline-flex h-8 w-14 items-center justify-center rounded-full transition-colors", on && "bg-white/15")}>
                    <t.icon className="size-5" aria-hidden />
                  </span>
                  {t.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <ResultOverlay display={display} onDismiss={dismiss} />
      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={logout}
        tone="primary"
        title="Quitter le contrôle ?"
        description="Il faudra saisir à nouveau le code d'accès pour reprendre."
        confirmLabel="Se déconnecter"
      />
    </div>
  );
}
