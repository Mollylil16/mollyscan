"use client";

import { useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import type { EventDTO, TicketTypeDTO } from "@/types/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { supabase } from "@/lib/client/auth";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Card, ColorDot } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { CreativePicker, creaOf, type CreaDraft } from "@/components/event-wizard/creative-picker";

/** Créa facultative par catégorie : ajout, remplacement, retrait (retour à l'affiche de l'événement). */
export function CategoryCreatives({ event, onDone }: { event: EventDTO; onDone: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState<TicketTypeDTO | null>(null);
  const [crea, setCrea] = useState<CreaDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<TicketTypeDTO | null>(null);

  async function save() {
    if (!editing || !crea) return;
    setSaving(true);
    try {
      const { data } = await supabase().auth.getUser();
      if (!data.user) throw new Error("Votre session a expiré. Reconnectez-vous puis recommencez.");
      const stamp = Date.now().toString(36);
      const base = `${data.user.id}/${event.id}/types/${editing.id}-${stamp}`;
      const bucket = supabase().storage.from("posters");
      for (const [path, blob] of [
        [`${base}-poster.jpg`, crea.poster],
        [`${base}-bg.jpg`, crea.background],
      ] as const) {
        const { error } = await bucket.upload(path, blob, { upsert: true, contentType: "image/jpeg", cacheControl: "3600" });
        if (error) throw new Error("L'envoi de l'image a échoué. Vérifiez votre connexion et réessayez.");
      }
      await api(`/api/events/${event.id}/ticket-types/${editing.id}/poster`, {
        body: { posterPath: `${base}-poster.jpg`, ticketBgPath: `${base}-bg.jpg`, bgAspect: crea.bgAspect },
      });
      toast.success(`Créa de « ${editing.name} » enregistrée.`);
      setEditing(null);
      setCrea(null);
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setSaving(true);
    try {
      await api(`/api/events/${event.id}/ticket-types/${removing.id}/poster`, { method: "DELETE" });
      toast.success(`« ${removing.name} » utilise de nouveau l'affiche de l'événement.`);
      setRemoving(null);
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold">Visuels des catégories</h2>
      <p className="mt-1 text-sm text-muted">Facultatif : une créa par catégorie (ex. « PASS 5 000 F »). Les QR ne changent pas.</p>
      <ul className="mt-4 divide-y divide-line">
        {event.ticketTypes.map((t) => {
          const c = creaOf(t);
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
              {c.ticketBgUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- URL signée Supabase de courte durée
                <img src={c.ticketBgUrl} alt="" className="h-12 w-28 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="inline-flex h-12 w-28 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-xs text-subtle">Affiche</span>
              )}
              <span className="flex min-w-0 flex-1 items-center gap-2 font-medium">
                <ColorDot color={t.color} />
                <span className="truncate">{t.name}</span>
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" className="min-h-11" onClick={() => setEditing(t)}>
                  <ImagePlus className="size-4" aria-hidden />
                  {c.ticketBgUrl ? "Changer la créa" : "Ajouter une créa"}
                </Button>
                {c.ticketBgUrl && (
                  <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setRemoving(t)} aria-label={`Retirer la créa de ${t.name}`}>
                    <Trash2 className="size-4" aria-hidden />
                    Retirer
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog
        open={!!editing}
        onClose={() => !saving && (setEditing(null), setCrea(null))}
        dismissible={!saving}
        title={editing ? `Créa de « ${editing.name} »` : ""}
        description="Une créa déjà en forme de ticket (très large) est posée nette ; le talon reprend ses couleurs."
        className="ms-dialog-wide"
      >
        {editing && (
          <>
            <CreativePicker
              value={crea}
              onChange={setCrea}
              preview={{ eventName: event.name, startsAt: event.startsAt, venue: event.venue, typeName: editing.name, color: editing.color, price: editing.price, kind: editing.kind }}
            />
            <Button size="lg" block className="mt-5" disabled={!crea} loading={saving} onClick={save}>
              Enregistrer la créa
            </Button>
          </>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        loading={saving}
        tone="primary"
        title="Retirer cette créa ?"
        description="Les billets de cette catégorie utiliseront de nouveau l'affiche de l'événement."
        confirmLabel="Retirer la créa"
      />
    </Card>
  );
}
