"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { Sparkles } from "lucide-react";
import type { EventDTO } from "@/types/contracts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { PosterPicker } from "@/components/event-wizard/poster-picker";
import { PublishScreen, usePublish } from "@/components/event-wizard/publish";
import type { PosterDraft } from "@/components/event-wizard/draft";

const nf = new Intl.NumberFormat("fr-FR");

/** Brouillon (création interrompue) : on termine ici, sans tout recommencer. */
export function FinalizeDraft({ event, onDone }: { event: EventDTO; onDone: () => void }) {
  const [poster, setPoster] = useState<PosterDraft | null>(null);
  const [replace, setReplace] = useState(!event.ticketBgUrl);
  const { state, run } = usePublish({ input: null, poster, existingEventId: event.id, resumePath: `/evenements/${event.id}` });
  const router = useRouter();
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function doDelete() {
    setDeleting(true);
    try {
      await api(`/api/events/${event.id}`, { method: "DELETE" });
      toast.success("Brouillon supprimé.");
      router.replace("/tableau-de-bord");
    } catch (e) {
      toast.error(errorMessage(e));
      setDeleting(false);
      setConfirmDelete(false);
    }
  }
  const planned = event.ticketTypes.reduce((s, t) => s + t.quantity, 0);
  const types = event.ticketTypes.map((t) => ({ key: t.id, name: t.name, kind: t.kind, price: t.price, color: t.color }));
  const bgUrl = poster?.backgroundUrl ?? event.ticketBgUrl ?? "";

  return (
    <Card className="ring-signature">
      <h2 className="font-display text-xl font-bold">Terminez la création</h2>
      <p className="mt-1 text-muted">
        {event.ticketBgUrl
          ? `L'affiche est prête. Il reste à générer les ${nf.format(planned)} tickets.`
          : "Ajoutez l'affiche, puis générez les tickets."}
      </p>
      {replace ? (
        <div className="mt-6">
          <PosterPicker value={poster} onChange={setPoster} types={types} eventName={event.name} startsAt={event.startsAt} venue={event.venue} />
        </div>
      ) : (
        <button type="button" onClick={() => setReplace(true)} className="mt-2 min-h-11 text-sm font-semibold text-accent">
          Changer l&apos;affiche
        </button>
      )}
      <Button
        size="lg"
        variant="glow"
        block
        className="mt-6"
        disabled={!poster && !event.ticketBgUrl}
        loading={state.status === "running"}
        onClick={() => run(poster ? "upload" : "generate")}
      >
        <Sparkles className="size-5" aria-hidden />
        Générer {nf.format(planned)} tickets
      </Button>
      <Button variant="ghost" block className="mt-3 text-danger" onClick={() => setConfirmDelete(true)} disabled={state.status === "running"}>
        <Trash2 className="size-5" aria-hidden />
        Supprimer le brouillon
      </Button>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={doDelete}
        loading={deleting}
        title="Supprimer ce brouillon ?"
        description="L'événement, ses catégories et son affiche seront supprimés. Aucun ticket n'a encore été généré."
        confirmLabel="Supprimer le brouillon"
      />
      <PublishScreen
        state={state}
        planned={planned}
        backgroundUrl={bgUrl}
        onRetry={() => state.status === "error" && run(state.step)}
        onFinish={onDone}
        resumePath={`/evenements/${event.id}`}
      />
    </Card>
  );
}
