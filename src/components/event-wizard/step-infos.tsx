"use client";

import { TextAreaField, TextField } from "@/components/ui/field";
import type { InfoDraft, InfoErrors } from "./draft";

export function StepInfos({
  value,
  onChange,
  errors,
}: {
  value: InfoDraft;
  onChange: (v: InfoDraft) => void;
  errors: InfoErrors;
}) {
  const set = (k: keyof InfoDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ ...value, [k]: e.target.value });

  return (
    <div className="flex flex-col gap-5">
      <TextField
        label="Nom de l'événement"
        placeholder="Ex. Afro Night Vol. 7"
        value={value.name}
        onChange={set("name")}
        error={errors.name}
        maxLength={120}
        autoComplete="off"
        required
      />
      <TextField
        label="Lieu"
        placeholder="Ex. Palais de la Culture, Abidjan"
        value={value.venue}
        onChange={set("venue")}
        error={errors.venue}
        maxLength={160}
        required
      />
      <TextField label="Ville" optional placeholder="Abidjan" value={value.city} onChange={set("city")} error={errors.city} maxLength={60} autoComplete="address-level2" />
      <div className="grid grid-cols-[1.4fr_1fr] gap-3">
        <TextField label="Date" type="date" value={value.date} onChange={set("date")} error={errors.date} required />
        <TextField label="Heure" type="time" value={value.time} onChange={set("time")} error={errors.time} required />
      </div>
      <p className="-mt-2 text-[13px] text-subtle">Heure imprimée telle quelle sur les tickets (heure d&apos;Abidjan, GMT).</p>
      <TextAreaField
        label="Description"
        optional
        placeholder="Programme, artistes, consignes d'accès…"
        value={value.description}
        onChange={set("description")}
        error={errors.description}
        maxLength={2000}
        rows={4}
      />
    </div>
  );
}
