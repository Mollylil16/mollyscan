import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Skeleton } from "@/components/ui/misc";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function ConnexionPage() {
  return (
    <AuthShell
      title="Bon retour"
      subtitle={
        <>
          Pas encore de compte ?{" "}
          <Link href="/inscription" className="font-semibold text-accent underline-offset-4 hover:underline">
            Créer un compte
          </Link>
        </>
      }
    >
      <Suspense
        fallback={
          <div className="flex flex-col gap-5" aria-busy>
            <Skeleton className="h-[74px]" />
            <Skeleton className="h-[74px]" />
            <Skeleton className="h-13 rounded-full" />
          </div>
        }
      >
        <LoginForm />
      </Suspense>
      <p className="mt-6 border-t border-line pt-5 text-center text-sm text-muted">
        Contrôleur à l&apos;entrée ?{" "}
        <Link href="/scan" className="font-semibold text-accent underline-offset-4 hover:underline">
          Connexion scanneur
        </Link>
      </p>
    </AuthShell>
  );
}
