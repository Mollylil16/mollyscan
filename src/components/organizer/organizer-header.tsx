"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogOut, Store } from "lucide-react";
import { Logo } from "@/components/brand";
import { IconButton } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { supabase } from "@/lib/client/auth";

export function OrganizerHeader() {
  const router = useRouter();
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    supabase()
      .auth.getUser()
      .then(({ data }) => {
        const meta = data.user?.user_metadata as { full_name?: string; org_name?: string } | undefined;
        if (alive) setName(meta?.org_name || meta?.full_name || data.user?.email || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  async function logout() {
    await supabase().auth.signOut().catch(() => {});
    router.replace("/connexion");
    router.refresh();
  }

  return (
    <header className="glass sticky top-0 z-40 border-b border-line">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo href="/tableau-de-bord" />
        <div className="flex min-w-0 items-center gap-1">
          {name && <span className="mr-2 hidden max-w-[220px] truncate text-sm text-muted sm:block">{name}</span>}
          <Link
            href="/tableau-de-bord/profil"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg"
          >
            <Store className="size-5" aria-hidden />
            <span className="hidden sm:inline">Ma page publique</span>
            <span className="sr-only sm:hidden">Ma page publique</span>
          </Link>
          <ThemeToggle />
          <IconButton label="Se déconnecter" onClick={logout}>
            <LogOut className="size-5" aria-hidden />
          </IconButton>
        </div>
      </div>
    </header>
  );
}
