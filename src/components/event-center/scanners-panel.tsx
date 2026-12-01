"use client";

import { useState } from "react";
import { Copy, KeyRound, Plus, ScanLine, TriangleAlert, UserRound } from "lucide-react";
import type { CreateScannerInput, EventDTO, ScannerDTO, UpdateScannerInput } from "@/types/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/hooks";
import { appUrl, copyText, whatsappShareUrl } from "@/lib/client/share";
import { formatTime } from "@/lib/format";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { Badge, Card, EmptyState, ErrorState, Skeleton, Switch } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { WhatsAppIcon } from "@/components/brand";

export function ScannersPanel({ event }: { event: EventDTO }) {
  const toast = useToast();
  const { data, error, loading, reload, setData } = useApi<{ items: ScannerDTO[] }>(`/api/events/${event.id}/scanners`);
  const [label, setLabel] = useState("");
  const [canResell, setCanResell] = useState(false);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reveal, setReveal] = useState<{ label: string; code: string } | null>(null);
  const [copied, setCopied] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (label.trim().length < 2) return setLabelError("Donnez un nom, par exemple « Portail A ».");
    setLabelError(null);
    setCreating(true);
    try {
      const body: CreateScannerInput = { label: label.trim(), canResell: event.allowResale && canResell };
      const res = await api<{ scanner: ScannerDTO; accessCode: string }>(`/api/events/${event.id}/scanners`, { body });
      setData((d) => ({ items: [...(d?.items ?? []), res.scanner] }));
      setReveal({ label: res.scanner.label, code: res.accessCode });
      setCopied(false);
      setLabel("");
      setCanResell(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function patch(s: ScannerDTO, body: UpdateScannerInput) {
    const prev = data;
    setData((d) => ({ items: (d?.items ?? []).map((x) => (x.id === s.id ? { ...x, ...body } : x)) }));
    try {
      const res = await api<{ scanner: ScannerDTO }>(`/api/events/${event.id}/scanners/${s.id}`, { method: "PATCH", body });
      setData((d) => ({ items: (d?.items ?? []).map((x) => (x.id === s.id ? res.scanner : x)) }));
    } catch (err) {
      setData(() => prev);
      toast.error(errorMessage(err));
    }
  }

  const shareText = reveal
    ? `Bonjour ! Votre accès scanneur pour « ${event.name} » (${reveal.label}).\nOuvrez ${appUrl("/scan")} et saisissez le code : ${reveal.code}\nNe partagez ce code avec personne.`
    : "";

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr] [&>*]:min-w-0">
      <Card>
        <h2 className="font-display text-lg font-bold">Ajouter un contrôleur</h2>
        <p className="mt-1 text-sm text-muted">Chaque contrôleur reçoit un code d&apos;accès personnel pour scanner depuis son téléphone.</p>
        <form onSubmit={create} className="mt-4 flex flex-col gap-4" noValidate>
          <TextField label="Nom du poste" placeholder="Portail A, Entrée VIP…" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} error={labelError} />
          {event.allowResale ? (
            <Switch checked={canResell} onChange={setCanResell} label="Peut vendre sur place" description="Wave ou espèces, envoi du ticket par WhatsApp." />
          ) : (
            <p className="text-sm text-subtle">La revente sur place n&apos;est pas activée pour cet événement.</p>
          )}
          <Button type="submit" size="lg" loading={creating}>
            <Plus className="size-5" aria-hidden />
            Créer l&apos;accès
          </Button>
        </form>
      </Card>

      <Card>
        <h2 className="font-display text-lg font-bold">Contrôleurs</h2>
        {loading && !data ? (
          <div className="mt-4 space-y-2" aria-busy>
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-20 rounded-2xl" />
          </div>
        ) : error && !data ? (
          <ErrorState className="mt-4" message={error.message} onRetry={() => reload()} />
        ) : (data?.items.length ?? 0) === 0 ? (
          <EmptyState className="mt-4 py-8" icon={<ScanLine className="size-6" aria-hidden />} title="Aucun contrôleur" body="Créez un accès pour chaque portail ou chaque personne à l'entrée." />
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {data!.items.map((s) => (
              <li key={s.id} className="py-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted">
                    <UserRound className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{s.label}</p>
                    <p className="text-xs text-subtle">{s.lastSeenAt ? `Vu à ${formatTime(s.lastSeenAt)}` : "Jamais connecté"}</p>
                  </div>
                  {s.active ? <Badge tone="ok">Actif</Badge> : <Badge>Désactivé</Badge>}
                </div>
                <div className="mt-2 grid gap-1 pl-[52px]">
                  <Switch checked={s.active} onChange={(v) => patch(s, { active: v })} label="Accès actif" />
                  {event.allowResale && <Switch checked={s.canResell} onChange={(v) => patch(s, { canResell: v })} label="Peut vendre" disabled={!s.active} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog
        open={!!reveal}
        onClose={() => setReveal(null)}
        dismissible={copied}
        title={`Code d'accès · ${reveal?.label ?? ""}`}
        description={
          <span className="flex items-start gap-2 font-medium text-warn">
            <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
            Il ne sera plus affiché. Copiez-le ou envoyez-le maintenant au contrôleur.
          </span>
        }
      >
        {reveal && (
          <>
            <p className="ring-signature flex items-center justify-center gap-3 rounded-3xl py-6 font-mono text-[34px] font-bold tracking-[0.16em] sm:text-[40px]" aria-label={`Code : ${reveal.code.split("").join(" ")}`}>
              <KeyRound className="size-6 text-accent" aria-hidden />
              {reveal.code}
            </p>
            <div className="mt-5 grid gap-3">
              <ButtonLink href={whatsappShareUrl(shareText)} external variant="whatsapp" size="lg" block onClick={() => setCopied(true)}>
                <WhatsAppIcon />
                Envoyer par WhatsApp
              </ButtonLink>
              <Button
                variant="secondary"
                size="lg"
                block
                onClick={async () => {
                  if (await copyText(reveal.code)) {
                    setCopied(true);
                    toast.success("Code copié.");
                  } else toast.error("Copie impossible : notez le code.");
                }}
              >
                <Copy className="size-5" aria-hidden />
                Copier le code
              </Button>
              <Button variant="ghost" block onClick={() => setReveal(null)}>
                {copied ? "Terminé" : "J'ai noté le code, fermer"}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
