"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { authErrorMessage, safeNext, supabase } from "@/lib/client/auth";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const next = safeNext(params.get("next") ?? params.get("redirect") ?? params.get("redirectTo"));
  const confirmed = params.get("confirme") === "1";
  const code = params.get("code");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [exchanging, setExchanging] = useState(!!code);
  const exchanged = useRef(false);

  // Retour du lien de confirmation (flux PKCE) : on ouvre la session directement si possible.
  useEffect(() => {
    if (!code || exchanged.current) return;
    exchanged.current = true;
    supabase()
      .auth.exchangeCodeForSession(code)
      .then(({ error: err }) => {
        if (!err) {
          toast.success("E-mail confirmé. Bienvenue !");
          router.replace(next);
          router.refresh();
        } else {
          // lien ouvert sur un autre appareil : la confirmation est faite, il reste à se connecter
          setExchanging(false);
        }
      })
      .catch(() => setExchanging(false));
  }, [code, next, router, toast]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setUnconfirmed(false);
    if (!email.trim() || !password) {
      setError("Indiquez votre e-mail et votre mot de passe.");
      return;
    }
    setLoading(true);
    const { error: err } = await supabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (err) {
      setLoading(false);
      setError(authErrorMessage(err));
      setUnconfirmed(err.code === "email_not_confirmed" || /not confirmed/i.test(err.message));
      return;
    }
    router.replace(next);
    router.refresh();
  }

  async function resend() {
    const { error: err } = await supabase().auth.resend({
      type: "signup",
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: `${window.location.origin}/connexion?confirme=1` },
    });
    if (err) toast.error(authErrorMessage(err));
    else toast.success("E-mail de confirmation renvoyé.");
  }

  if (exchanging) {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center" role="status">
        <span className="size-8 animate-spin-slow rounded-full border-2 border-line-strong border-t-accent" aria-hidden />
        <p className="text-muted">Activation de votre compte…</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {(confirmed || code) && (
        <p className="flex items-start gap-2 rounded-2xl bg-[rgb(61_220_132/0.12)] px-4 py-3 text-[15px] font-medium text-ok" role="status">
          <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
          E-mail confirmé. Connectez-vous pour continuer.
        </p>
      )}
      <TextField
        label="E-mail"
        type="email"
        inputMode="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
      />
      <PasswordField
        label="Mot de passe"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      {error && (
        <div role="alert" className="rounded-2xl bg-[rgb(255_107_122/0.12)] px-4 py-3 text-[15px] font-medium text-danger">
          {error}
          {unconfirmed && (
            <button type="button" onClick={resend} className="mt-2 block min-h-11 font-semibold text-fg underline underline-offset-4">
              Renvoyer l&apos;e-mail de confirmation
            </button>
          )}
        </div>
      )}
      <Button type="submit" size="lg" loading={loading} block>
        Se connecter
      </Button>
    </form>
  );
}
