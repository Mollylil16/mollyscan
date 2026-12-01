"use client";

import { useState } from "react";
import { ImageUp } from "lucide-react";
import type { AttachPosterInput, EventDTO } from "@/types/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { supabase } from "@/lib/client/auth";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { PosterPicker } from "@/components/event-wizard/poster-picker";
import type { PosterDraft } from "@/components/event-wizard/draft";

/**
 * Remplace l'affiche d'un événement (même publié) : le fond 16:9 est recomposé dans le navigateur.
 * Les QR ne dépendent pas du fond : les tickets déjà imprimés restent valables.
 */
export function ReplacePoster({ event, onDone }: { event: EventDTO; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [poster, setPoster] = useState<PosterDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const types = event.ticketTypes.map((t) => ({ key: t.id, name: t.name, kind: t.kind, price: t.price, color: t.color }));

  async function save() {
    if (!poster) return;
    setSaving(true);
    try {
      const { data } = await supabase().auth.getUser();
      if (!data.user) throw new Error("Votre session a expiré. Reconnectez-vous puis recommencez.");
      // nouveaux noms de fichiers : évite qu'un cache serve l'ancienne image
      const stamp = Date.now().toString(36);
      const base = `${data.user.id}/${event.id}`;
      const body: AttachPosterInput = { posterPath: `${base}/poster-${stamp}.jpg`, ticketBgPath: `${base}/ticket-bg-${stamp}.jpg` };
      const bucket = supabase().storage.from("posters");
      for (const [path, blob] of [
        [body.posterPath, poster.poster],
        [body.ticketBgPath, poster.background],
      ] as const) {
        const { error } = await bucket.upload(path, blob, { upsert: true, contentType: "image/jpeg", cacheControl: "3600" });
        if (error) throw new Error("L'envoi de l'image a échoué. Vérifiez votre connexion et réessayez.");
      }
      await api(`/api/events/${event.id}/poster`, { body });
      toast.success("Affiche mise à jour. Les prochains PDF et tickets numériques l'utiliseront.");
      setOpen(false);
      setPoster(null);
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" className="min-h-11" onClick={() => setOpen(true)}>
        <ImageUp className="size-4" aria-hidden />
        Changer l&apos;affiche
      </Button>
      <Dialog
        open={open}
        onClose={() => !saving && setOpen(false)}
        dismissible={!saving}
        title="Changer l'affiche"
        description="Le ticket est recomposé au format paysage 16:9. Les QR ne changent pas : les tickets déjà imprimés restent valables."
        className="ms-dialog-wide sm:p-7"
      >
        <PosterPicker value={poster} onChange={setPoster} types={types} eventName={event.name} startsAt={event.startsAt} venue={event.venue} />
        <Button size="lg" block className="mt-6" disabled={!poster} loading={saving} onClick={save}>
          Enregistrer la nouvelle affiche
        </Button>
      </Dialog>
    </>
  );
}
