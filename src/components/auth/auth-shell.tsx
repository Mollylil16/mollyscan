import { Logo } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

/** Mise en page des écrans de compte : formulaire centré, marque discrète, halo signature. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <div aria-hidden className="aurora pointer-events-none absolute inset-0" />
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="relative z-10 flex flex-1 items-start justify-center px-4 pb-16 pt-6 sm:items-center sm:pt-0">
        <div className="w-full max-w-md">
          <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
          <div className="mt-8 rounded-3xl border border-line bg-surface/90 p-5 shadow-[var(--shadow-lg)] sm:p-7">{children}</div>
        </div>
      </main>
    </div>
  );
}
