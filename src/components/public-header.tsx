import { Logo } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";

/** En-tête des pages publiques (vitrine, structures). */
export function PublicHeader() {
  return (
    <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
      <Logo />
      <nav className="flex items-center gap-1" aria-label="Navigation">
        <ButtonLink href="/evenements" variant="ghost" size="md">
          Événements
        </ButtonLink>
        <span className="hidden sm:block">
          <ButtonLink href="/connexion" variant="secondary" size="md">
            Organisateur
          </ButtonLink>
        </span>
      </nav>
    </header>
  );
}
