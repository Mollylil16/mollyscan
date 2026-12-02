"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, ExternalLink, ImagePlus, Trash2 } from "lucide-react";
import type { OrganizerProfileDTO, UpdateProfileInput } from "@/types/contracts";
import { api, errorMessage } from "@/lib/client/api";
import { supabase } from "@/lib/client/auth";
import { useApi } from "@/lib/client/hooks";
import { copyText, whatsappShareUrl } from "@/lib/client/share";
import { decodeImage, drawableSize, releaseDrawable } from "@/lib/client/ticket-canvas";
import { Button, ButtonLink } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/field";
import { Card, ErrorState, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { WhatsAppIcon } from "@/components/brand";

/** Recadrage carré centré ≤ 512 px (JPEG), fait dans le navigateur avant l'envoi. */
async function squareLogo(file: File): Promise<Blob> {
  const img = await decodeImage(file, 1024);
  try {
    const { w, h } = drawableSize(img);
    const side = Math.min(w, h);
    const out = Math.min(512, side);
    const c = document.createElement("canvas");
    c.width = out;
    c.height = out;
    const cx = c.getContext("2d")!;
    cx.fillStyle = "#FFFFFF";
    cx.fillRect(0, 0, out, out);
    cx.imageSmoothingQuality = "high";
    cx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Logo illisible."))), "image/jpeg", 0.9));
    c.width = 0;
    c.height = 0;
    return blob;
  } finally {
    releaseDrawable(img);
  }
}

function Form({ profile, onSaved }: { profile: OrganizerProfileDTO; onSaved: (p: OrganizerProfileDTO) => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({
    publicName: profile.name ?? "",
    bio: profile.bio ?? "",
    city: profile.city ?? "",
    slug: profile.slug,
    facebook: profile.links?.facebook ?? "",
    instagram: profile.links?.instagram ?? "",
    tiktok: profile.links?.tiktok ?? "",
    whatsapp: profile.links?.whatsapp ?? "",
    website: profile.links?.website ?? "",
  });
  const [logoUrl, setLogoUrl] = useState(profile.logoUrl);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [errors, setErrors] = useState<{ slug?: string; publicName?: string; form?: string }>({});
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  async function patch(body: UpdateProfileInput, ok: string) {
    const { profile: p } = await api<{ profile: OrganizerProfileDTO }>("/api/me/profile", { method: "PATCH", body });
    onSaved(p);
    setLogoUrl(p.logoUrl);
    toast.success(ok);
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    setLogoBusy(true);
    try {
      const blob = await squareLogo(file);
      const { data } = await supabase().auth.getUser();
      if (!data.user) throw new Error("Votre session a expiré. Reconnectez-vous.");
      const path = `${data.user.id}/profile/logo-${Date.now()}.jpg`;
      const { error } = await supabase().storage.from("posters").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (error) throw new Error("L'envoi du logo a échoué. Réessayez.");
      await patch({ logoPath: path }, "Logo mis à jour.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLogoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const er: typeof errors = {};
    const slug = v.slug.trim().toLowerCase();
    if (!/^[a-z0-9-]{3,40}$/.test(slug)) er.slug = "3 à 40 caractères : lettres minuscules, chiffres et tirets.";
    if (v.publicName.trim() && v.publicName.trim().length < 2) er.publicName = "2 caractères minimum.";
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      await patch(
        {
          publicName: v.publicName.trim() || null,
          bio: v.bio.trim() || null,
          city: v.city.trim() || null,
          slug,
          links: {
            facebook: v.facebook.trim() || null,
            instagram: v.instagram.trim() || null,
            tiktok: v.tiktok.trim() || null,
            whatsapp: v.whatsapp.replace(/\D/g, "") || null,
            website: v.website.trim() || null,
          },
        },
        "Page publique enregistrée.",
      );
    } catch (err) {
      const msg = errorMessage(err);
      if (/slug|adresse|déjà/i.test(msg)) setErrors({ slug: msg });
      else setErrors({ form: msg });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 lg:grid-cols-[1fr_1.4fr] [&>*]:min-w-0">
      <Card>
        <h2 className="font-display text-lg font-bold">Logo</h2>
        <div className="mt-4 flex items-center gap-4">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo public
            <img src={logoUrl} alt="Votre logo" className="size-20 rounded-full object-cover ring-2 ring-line-strong" />
          ) : (
            <span className="inline-flex size-20 items-center justify-center rounded-full bg-signature font-display text-3xl font-extrabold text-white" aria-hidden>
              {(v.publicName || profile.name).slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="flex flex-col gap-2">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => uploadLogo(e.target.files?.[0])} />
            <Button variant="secondary" onClick={() => fileRef.current?.click()} loading={logoBusy}>
              <ImagePlus className="size-4" aria-hidden />
              {logoUrl ? "Changer" : "Ajouter un logo"}
            </Button>
            {logoUrl && (
              <Button variant="ghost" onClick={() => patch({ logoPath: null }, "Logo retiré.").catch((e) => toast.error(errorMessage(e)))}>
                <Trash2 className="size-4" aria-hidden />
                Retirer
              </Button>
            )}
          </div>
        </div>
        <p className="mt-3 text-xs text-subtle">Recadré en carré automatiquement.</p>

        <div className="mt-6 border-t border-line pt-5">
          <p className="text-sm font-medium">Lien de votre page</p>
          <p className="mt-1.5 break-all rounded-2xl bg-surface-2 px-4 py-3 font-mono text-sm">{profile.publicUrl}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={async () => ((await copyText(profile.publicUrl)) ? toast.success("Lien copié.") : toast.error("Copie impossible."))}>
              <Copy className="size-4" aria-hidden />
              Copier
            </Button>
            <ButtonLink href={whatsappShareUrl(`Retrouvez tous nos événements : ${profile.publicUrl}`)} external variant="whatsapp">
              <WhatsAppIcon />
              Partager
            </ButtonLink>
          </div>
          <ButtonLink href={`/o/${profile.slug}`} variant="ghost" block className="mt-2">
            <ExternalLink className="size-4" aria-hidden />
            Voir ma page
          </ButtonLink>
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-4">
          <TextField label="Nom public" optional placeholder={profile.name} value={v.publicName} onChange={set("publicName")} error={errors.publicName} maxLength={80} />
          <TextAreaField label="Présentation" optional value={v.bio} onChange={set("bio")} maxLength={500} rows={4} hint={`${v.bio.length} / 500`} />
          <TextField label="Ville" optional placeholder="Abidjan" value={v.city} onChange={set("city")} maxLength={60} />
          <TextField
            label="Adresse de la page"
            value={v.slug}
            onChange={(e) => setV((s) => ({ ...s, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 40) }))}
            error={errors.slug}
            hint={`…/o/${v.slug || "votre-structure"}`}
            inputClassName="font-mono"
          />
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Réseaux (facultatif)</legend>
            <TextField label="WhatsApp" type="tel" inputMode="tel" placeholder="2250700000000" value={v.whatsapp} onChange={set("whatsapp")} />
            <TextField label="Instagram" placeholder="@votrestructure" value={v.instagram} onChange={set("instagram")} />
            <TextField label="Facebook" placeholder="lien ou nom de page" value={v.facebook} onChange={set("facebook")} />
            <TextField label="TikTok" placeholder="@votrestructure" value={v.tiktok} onChange={set("tiktok")} />
            <TextField label="Site web" type="url" placeholder="https://" value={v.website} onChange={set("website")} className="sm:col-span-2" />
          </fieldset>
          {errors.form && (
            <p role="alert" className="rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
              {errors.form}
            </p>
          )}
          <Button type="submit" size="lg" loading={saving}>
            Enregistrer
          </Button>
        </div>
      </Card>
    </form>
  );
}

export function ProfileForm() {
  const { data, error, loading, reload, setData } = useApi<{ profile: OrganizerProfileDTO }>("/api/me/profile");
  return (
    <div>
      <Link href="/tableau-de-bord" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden />
        Tableau de bord
      </Link>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Ma page publique</h1>
      <p className="mt-1 text-muted">Votre vitrine : vos événements à venir, votre présentation et vos réseaux.</p>
      <div className="mt-8">
        {loading && !data ? (
          <Skeleton className="h-96 rounded-3xl" />
        ) : !data ? (
          <ErrorState message={error?.message ?? "Profil indisponible."} onRetry={() => reload()} />
        ) : (
          <Form key={data.profile.slug} profile={data.profile} onSaved={(p) => setData(() => ({ profile: p }))} />
        )}
      </div>
    </div>
  );
}
