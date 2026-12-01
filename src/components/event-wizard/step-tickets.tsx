"use client";

import { AnimatePresence, m } from "motion/react";
import { Check, Crown, Minus, Plus, Tag, Trash2 } from "lucide-react";
import { DEFAULT_TYPE_COLORS, INVITE_COLOR } from "@/lib/ticket-layout";
import { formatFCFA, formatLocalPhone } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, TextField, inputClass } from "@/components/ui/field";
import { Segmented, Switch } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";
import {
  MAX_PER_TYPE,
  formatDigits,
  newCategory,
  nextPaidColor,
  potentialRevenue,
  totalTickets,
  type CategoryDraft,
  type TicketsDraft,
  type TicketsErrors,
} from "./draft";

const PALETTE = [...DEFAULT_TYPE_COLORS, INVITE_COLOR];
const COLOR_NAMES: Record<string, string> = {
  "#7C5CFF": "violet",
  "#FF5C8A": "rose",
  "#FFB547": "ambre",
  "#22C7A9": "turquoise",
  "#3BA3FF": "bleu",
  "#F2F2F7": "blanc",
  [INVITE_COLOR]: "or",
};

const nf = new Intl.NumberFormat("fr-FR");

function CategoryCard({
  cat,
  index,
  errors,
  canRemove,
  onChange,
  onRemove,
  usedColors,
}: {
  cat: CategoryDraft;
  index: number;
  errors?: TicketsErrors["byKey"][string];
  canRemove: boolean;
  onChange: (c: CategoryDraft) => void;
  onRemove: () => void;
  usedColors: string[];
}) {
  const setQty = (q: number) => onChange({ ...cat, quantity: Math.max(0, Math.min(MAX_PER_TYPE, Math.round(q))) });
  return (
    <m.li
      layout
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
      className="relative overflow-hidden rounded-3xl border border-line bg-surface-2/60 p-4 sm:p-5"
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ background: cat.color }} />
      <div className="flex items-start gap-2">
        <TextField
          label={`Catégorie ${index + 1}`}
          className="flex-1"
          value={cat.name}
          maxLength={40}
          placeholder={cat.kind === "invite" ? "Invités" : "Standard, VIP…"}
          onChange={(e) => onChange({ ...cat, name: e.target.value })}
          error={errors?.name}
        />
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="mt-7 inline-flex size-12 shrink-0 items-center justify-center rounded-2xl text-muted hover:bg-surface-3 hover:text-danger"
            aria-label={`Supprimer la catégorie ${cat.name || index + 1}`}
          >
            <Trash2 className="size-5" aria-hidden />
          </button>
        )}
      </div>

      <Segmented
        className="mt-4"
        label="Type de ticket"
        value={cat.kind}
        onChange={(kind) =>
          onChange({
            ...cat,
            kind,
            color: kind === "invite" ? INVITE_COLOR : cat.color === INVITE_COLOR ? nextPaidColor(usedColors) : cat.color,
            name: kind === "invite" && !cat.name.trim() ? "Invités" : cat.name,
          })
        }
        options={[
          { value: "paid", label: <><Tag className="size-4" aria-hidden /> Payant</> },
          { value: "invite", label: <><Crown className="size-4" aria-hidden /> Invité spécial</> },
        ]}
      />

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {cat.kind === "paid" ? (
          <Field label="Prix" error={errors?.price}>
            {({ id, describedBy, invalid }) => (
              <div className="relative">
                <input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="5 000"
                  value={formatDigits(cat.price)}
                  onChange={(e) => onChange({ ...cat, price: e.target.value.replace(/\D/g, "").slice(0, 9).replace(/^0+/, "") })}
                  className={cn(inputClass, "pr-20 font-semibold tabular")}
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-subtle">FCFA</span>
              </div>
            )}
          </Field>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Prix</span>
            <p className="flex min-h-12 items-center rounded-2xl border border-dashed border-line-strong px-4 text-[15px] text-muted">
              Gratuit · imprimé « INVITÉ »
            </p>
          </div>
        )}
        <Field label="Quantité" error={errors?.quantity}>
          {({ id, describedBy, invalid }) => (
            <div className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => setQty(cat.quantity - (cat.quantity > 100 ? 10 : 1))}
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl border border-line-strong bg-surface-2 hover:bg-surface-3"
                aria-label="Diminuer la quantité"
              >
                <Minus className="size-5" aria-hidden />
              </button>
              <input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                inputMode="numeric"
                value={cat.quantity ? String(cat.quantity) : ""}
                onChange={(e) => setQty(parseInt(e.target.value.replace(/\D/g, "") || "0", 10))}
                className={cn(inputClass, "text-center font-semibold tabular")}
              />
              <button
                type="button"
                onClick={() => setQty(cat.quantity + (cat.quantity >= 100 ? 10 : 1))}
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl border border-line-strong bg-surface-2 hover:bg-surface-3"
                aria-label="Augmenter la quantité"
              >
                <Plus className="size-5" aria-hidden />
              </button>
            </div>
          )}
        </Field>
      </div>

      <fieldset className="mt-4">
        <legend className="text-sm font-medium">Couleur du badge</legend>
        <div className="mt-2 grid max-w-sm grid-cols-7">
          {PALETTE.map((c) => {
            const active = c === cat.color;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onChange({ ...cat, color: c })}
                aria-pressed={active}
                aria-label={`Couleur ${COLOR_NAMES[c] ?? c}${c === INVITE_COLOR ? " (conseillée pour les invités)" : ""}`}
                className="inline-flex h-11 w-full items-center justify-center rounded-full"
              >
                <span
                  className={cn(
                    "inline-flex size-8 items-center justify-center rounded-full ring-1 ring-inset ring-black/15 transition-transform",
                    active && "scale-110 ring-2 ring-offset-2 ring-offset-[var(--surface-2)] ring-[var(--fg)]",
                  )}
                  style={{ background: c }}
                >
                  {active && <Check className={cn("size-4", c === "#F2F2F7" || c === "#FFB547" ? "text-[#0B0B12]" : "text-white")} aria-hidden />}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </m.li>
  );
}

export function StepTickets({
  value,
  onChange,
  errors,
}: {
  value: TicketsDraft;
  onChange: (v: TicketsDraft) => void;
  errors: TicketsErrors;
}) {
  const cats = value.categories;
  const total = totalTickets(cats);
  const revenue = potentialRevenue(cats);
  const update = (key: string, c: CategoryDraft) => onChange({ ...value, categories: cats.map((x) => (x.key === key ? c : x)) });
  const remove = (key: string) => onChange({ ...value, categories: cats.filter((x) => x.key !== key) });
  const add = (kind: CategoryDraft["kind"]) => onChange({ ...value, categories: [...cats, newCategory(kind, cats)] });

  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-4">
        <AnimatePresence initial={false}>
          {cats.map((c, i) => (
            <CategoryCard
              key={c.key}
              cat={c}
              index={i}
              errors={errors.byKey[c.key]}
              canRemove={cats.length > 1}
              onChange={(n) => update(c.key, n)}
              onRemove={() => remove(c.key)}
              usedColors={cats.map((x) => x.color)}
            />
          ))}
        </AnimatePresence>
      </ul>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={() => add("paid")}>
          <Plus className="size-5" aria-hidden />
          Un tarif
        </Button>
        <Button variant="secondary" onClick={() => add("invite")}>
          <Crown className="size-5" aria-hidden />
          Des invités
        </Button>
      </div>

      {/* total en direct */}
      <div className="ring-signature flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-4" aria-live="polite">
        <div>
          <p className="text-sm text-muted">Total</p>
          <p className="font-display text-2xl font-extrabold tabular">
            {nf.format(total)} ticket{total > 1 ? "s" : ""}
          </p>
        </div>
        {revenue > 0 && (
          <div className="sm:text-right">
            <p className="text-sm text-muted">Recette si tout est vendu</p>
            <p className="font-semibold tabular">{formatFCFA(revenue)}</p>
          </div>
        )}
        <div className="flex w-full gap-1 overflow-hidden rounded-full" aria-hidden>
          {cats.map((c) => (
            <span key={c.key} className="h-2 transition-[flex-grow] duration-500" style={{ background: c.color, flexGrow: Math.max(c.quantity, 0.0001) }} />
          ))}
        </div>
      </div>
      {errors.global && (
        <p role="alert" className="rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
          {errors.global}
        </p>
      )}

      <div className="rounded-3xl border border-line bg-surface-2/60 p-4 sm:p-5">
        <Switch
          checked={value.allowResale}
          onChange={(v) => onChange({ ...value, allowResale: v, resaleLimit: v && !value.resaleLimit ? "20" : value.resaleLimit })}
          label="Autoriser la revente sur place"
          description="Les contrôleurs autorisés pourront vendre des tickets à l'entrée (Wave ou espèces)."
        />
        {value.allowResale && (
          <TextField
            className="mt-4"
            label="Limite de tickets vendus sur place"
            optional
            inputMode="numeric"
            placeholder="Illimité"
            value={value.resaleLimit}
            onChange={(e) => onChange({ ...value, resaleLimit: e.target.value.replace(/\D/g, "").slice(0, 5) })}
            error={errors.resaleLimit}
            hint="Laissez vide pour ne pas limiter."
          />
        )}
        {value.allowResale && (
          <TextField
            className="mt-4"
            label="Numéro Wave qui reçoit les paiements"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            placeholder="07 05 01 95 09"
            value={formatLocalPhone(value.waveNumber)}
            onChange={(e) => onChange({ ...value, waveNumber: e.target.value.replace(/\D/g, "").slice(0, 15) })}
            error={errors.waveNumber}
            hint="Affiché en grand sur le téléphone des vendeurs."
          />
        )}
      </div>
    </div>
  );
}
