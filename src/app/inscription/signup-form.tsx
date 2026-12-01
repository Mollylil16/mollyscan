"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { authErrorMessage, supabase } from "@/lib/client/auth";
import { normalizePhone } from "@/lib/format";

type Errors = Partial<Record<"fullName" | "phone" | "email" | "password" | "form", string>>;

export function SignupForm() {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState({ fullName: "", phone: "", email: "", password: "", orgName: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (errors[k as keyof Errors]) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  function validate(): Errors {
    const er: Errors = {};
    if (values.fullName.trim().length < 2) er.fullName = "Indiquez votre nom complet.";
    const digits = values.phone.replace(/\D/g, "");
    if (digits.length < 8) er.phone = "Indiquez un numéro valide, par exemple 07 00 00 00 00.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) er.email = "Indiquez une adresse e-mail valide.";
    if (values.password.length < 8) er.password = "Au moins 8 caractères.";
    return er;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const er = validate();
    setErrors(er);
    if (Object.keys(er).length) return;
    setLoading(true);
    const email = values.email.trim().toLowerCase();
    const { data, error } = await supabase().auth.signUp({
      email,
      password: values.password,
      options: {
        emailRedirectTo: `${window.location.origin}/connexion?confirme=1`,
        data: {
          full_name: values.fullName.trim(),
          phone: normalizePhone(values.phone),
          org_name: values.orgName.trim() || null,
        },
      },
    });
    setLoading(false);
    if (error) {
      setErrors({ form: authErrorMessage(error) });
      return;
    }
    // Supabase renvoie un utilisateur sans identités si l'e-mail existe déjà (protection anti-énumération)
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      setErrors({ form: "Un compte existe déjà avec cet e-mail. Connectez-vous." });
      return;
    }
    if (data.session) {
      toast.success("Compte créé. Bienvenue !");
      router.replace("/tableau-de-bord");
      router.refresh();
      return;
    }
    setSentTo(email);
  }

  async function resend() {
    if (!sentTo) return;
    setResending(true);
    const { error } = await supabase().auth.resend({
      type: "signup",
      email: sentTo,
      options: { emailRedirectTo: `${window.location.origin}/connexion?confirme=1` },
    });
    setResending(false);
    if (error) toast.error(authErrorMessage(error));
    else toast.success("E-mail renvoyé. Pensez à regarder dans les spams.");
  }

  if (sentTo) {
    return (
      <div className="text-center" role="status">
        <div className="mx-auto inline-flex size-16 items-center justify-center rounded-2xl bg-surface-2 text-accent">
          <MailCheck className="size-8" aria-hidden />
        </div>
        <h2 className="mt-5 font-display text-xl font-bold">Confirmez votre e-mail</h2>
        <p className="mt-3 leading-relaxed text-muted">
          Nous avons envoyé un lien de confirmation à <strong className="break-all text-fg">{sentTo}</strong>. Ouvrez-le
          pour activer votre compte, puis connectez-vous.
        </p>
        <p className="mt-2 text-sm text-subtle">Rien reçu après 2 minutes ? Regardez dans les spams.</p>
        <div className="mt-6 flex flex-col gap-3">
          <Button variant="secondary" onClick={resend} loading={resending} block>
            Renvoyer l&apos;e-mail
          </Button>
          <Button variant="ghost" onClick={() => router.push("/connexion")} block>
            J&apos;ai confirmé, me connecter
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <TextField label="Nom complet" autoComplete="name" value={values.fullName} onChange={set("fullName")} error={errors.fullName} required />
      <TextField
        label="Téléphone (WhatsApp)"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="07 00 00 00 00"
        hint="Indicatif +225 ajouté si vous l'omettez."
        value={values.phone}
        onChange={set("phone")}
        error={errors.phone}
        required
      />
      <TextField label="E-mail" type="email" inputMode="email" autoComplete="email" value={values.email} onChange={set("email")} error={errors.email} required />
      <PasswordField
        label="Mot de passe"
        autoComplete="new-password"
        hint="Au moins 8 caractères."
        value={values.password}
        onChange={set("password")}
        error={errors.password}
        required
      />
      <TextField
        label="Nom de la structure"
        optional
        autoComplete="organization"
        placeholder="Ex. Teranga Events"
        value={values.orgName}
        onChange={set("orgName")}
      />
      {errors.form && (
        <p role="alert" className="rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
          {errors.form}
        </p>
      )}
      <Button type="submit" size="lg" loading={loading} block>
        Créer mon compte
      </Button>
    </form>
  );
}
