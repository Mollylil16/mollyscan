import QRCode from "qrcode";
import {
  ArrowRight,
  Banknote,
  Fingerprint,
  History,
  ImagePlus,
  Printer,
  ScanLine,
  ShieldCheck,
  TicketX,
  Wallet,
} from "lucide-react";
import { Logo, WhatsAppIcon } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { HeroTicket } from "@/components/landing/hero-ticket";
import { Reveal } from "@/components/landing/reveal";
import { UpcomingEvents } from "@/components/landing/upcoming-events";

/** QR de démonstration calculé au rendu serveur : la page d'accueil n'embarque pas la bibliothèque QR. */
function demoQr(): { path: string; size: number } {
  const qr = QRCode.create("MS1.K7P9Q2XMAB.demo-mollyscan", { errorCorrectionLevel: "Q" });
  const n = qr.modules.size;
  const margin = 2;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return { path: d, size: n + margin * 2 };
}

const STEPS = [
  {
    n: "01",
    icon: ImagePlus,
    title: "Créer",
    body: "Importez votre affiche, même carrée : elle devient un ticket de concert en paysage. Ajoutez vos catégories : tarif unique, plusieurs tarifs (Standard, VIP…) et invités spéciaux. Un talon détachable porte le QR de chaque ticket.",
  },
  {
    n: "02",
    icon: Printer,
    title: "Imprimer",
    body: "Un PDF A4 prêt pour l'imprimeur : 3 tickets par page avec traits de coupe. Ou envoyez-lui un lien sécurisé, sans qu'il ait besoin de compte.",
  },
  {
    n: "03",
    icon: ScanLine,
    title: "Scanner",
    body: "Vos contrôleurs se connectent avec un code et scannent avec leur téléphone. Vert : entrée valide. Rouge : refusé, avec la raison.",
  },
];

const FRAUD = [
  { icon: Fingerprint, title: "QR signé", body: "Chaque QR porte une signature. Un QR inventé ou modifié est refusé immédiatement." },
  { icon: ShieldCheck, title: "Le premier scan gagne", body: "Le ticket est marqué utilisé à l'instant où il passe. Une photocopie est refusée, avec l'heure et le portail du premier passage." },
  { icon: History, title: "Tout est tracé", body: "Chaque tentative, valide ou non, est enregistrée avec le contrôleur et l'heure." },
  { icon: TicketX, title: "Ticket perdu ? Annulé.", body: "Annulez un ticket volé ou perdu par son code : il sera refusé à l'entrée." },
];

export default function Home() {
  const qr = demoQr();
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <div aria-hidden className="aurora pointer-events-none absolute inset-x-0 top-0 h-[900px]" />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Logo href={null} />
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Accès">
          <ButtonLink href="/evenements" variant="ghost" size="sm" className="min-h-11">
            Événements
          </ButtonLink>
          <span className="hidden sm:block">
            <ButtonLink href="/scan" variant="ghost" size="sm">
              <ScanLine className="size-4" aria-hidden />
              Je suis scanneur
            </ButtonLink>
          </span>
          <ButtonLink href="/connexion" variant="secondary" size="sm" className="min-h-11">
            Connexion
          </ButtonLink>
        </nav>
      </header>

      <main className="relative z-10 flex-1">
        {/* HERO */}
        <section className="mx-auto flex w-full max-w-6xl flex-col items-center gap-12 px-4 pb-20 pt-8 text-center sm:px-6 lg:pt-14">
          <div className="flex max-w-3xl flex-col items-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface/70 px-3 py-1.5 text-[13px] font-medium text-muted">
              <span className="size-1.5 rounded-full bg-signature" aria-hidden />
              Billetterie QR pour l&apos;Afrique de l&apos;Ouest
            </p>
            <h1 className="mt-6 font-display text-[40px] font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-[68px]">
              Votre affiche devient un ticket <span className="text-signature">infalsifiable</span>.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted">
              Importez votre affiche : MollyScan crée des tickets QR uniques, prêts à imprimer. Le jour J, vos équipes
              contrôlent l&apos;entrée avec un simple téléphone, et revendent sur place.
            </p>
            <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
              <ButtonLink href="/inscription" size="lg" variant="glow">
                Créer mon événement
                <ArrowRight className="size-5" aria-hidden />
              </ButtonLink>
              <ButtonLink href="/scan" size="lg" variant="secondary">
                <ScanLine className="size-5" aria-hidden />
                Je suis scanneur
              </ButtonLink>
            </div>
            <p className="mt-6 text-sm text-subtle">Montants en FCFA · Revente Wave ou espèces · Envoi des tickets par WhatsApp</p>
          </div>
          <HeroTicket qrPath={qr.path} qrSize={qr.size} />
        </section>

        <UpcomingEvents />

        {/* 3 TEMPS */}
        <section className="border-t border-line bg-surface/40 py-20" aria-labelledby="temps">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Reveal>
              <h2 id="temps" className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Trois temps, zéro casse-tête.
              </h2>
              <p className="mt-3 max-w-xl text-muted">De l&apos;affiche au portail, tout se fait depuis votre téléphone.</p>
            </Reveal>
            <ol className="mt-12 grid gap-4 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.n} className="relative">
                  <Reveal delay={i * 0.12} className="h-full">
                    <div className="group relative h-full overflow-hidden rounded-3xl border border-line bg-surface p-6">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-accent">
                          <s.icon className="size-6" aria-hidden />
                        </span>
                        <span className="font-display text-4xl font-extrabold text-signature opacity-90">{s.n}</span>
                      </div>
                      <h3 className="mt-6 font-display text-xl font-bold">{s.title}</h3>
                      <p className="mt-2 leading-relaxed text-muted">{s.body}</p>
                    </div>
                  </Reveal>
                  {i < STEPS.length - 1 && (
                    <ArrowRight
                      aria-hidden
                      className="absolute -right-4 top-1/2 z-10 hidden size-6 -translate-y-1/2 rounded-full bg-bg p-1 text-subtle md:block"
                    />
                  )}
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ANTI-FRAUDE */}
        <section className="py-20" aria-labelledby="fraude">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
            <div>
              <Reveal>
                <p className="text-sm font-semibold uppercase tracking-widest text-accent">Anti-fraude</p>
                <h2 id="fraude" className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
                  Une photocopie ne passe pas deux fois.
                </h2>
              </Reveal>
              <ul className="mt-10 grid gap-6 sm:grid-cols-2">
                {FRAUD.map((f, i) => (
                  <li key={f.title}>
                    <Reveal delay={i * 0.08}>
                      <f.icon className="size-6 text-accent" aria-hidden />
                      <h3 className="mt-3 font-semibold">{f.title}</h3>
                      <p className="mt-1 text-[15px] leading-relaxed text-muted">{f.body}</p>
                    </Reveal>
                  </li>
                ))}
              </ul>
            </div>
            <Reveal delay={0.1}>
              <div className="mx-auto grid max-w-md grid-cols-2 gap-4" aria-label="Exemples d'écrans du scanneur">
                <div className="flex aspect-[9/17] flex-col items-center justify-center rounded-[28px] bg-[#0F7A37] p-4 text-center text-white shadow-[var(--shadow-lg)]">
                  <ShieldCheck className="size-12" aria-hidden />
                  <p className="mt-3 font-display text-xl font-extrabold leading-tight">ENTRÉE VALIDE</p>
                  <span className="mt-3 rounded-full bg-white px-3 py-1 font-display text-sm font-bold text-[#0B0B12]">VIP</span>
                  <p className="mt-2 font-mono text-sm opacity-90">N° 0042</p>
                </div>
                <div className="flex aspect-[9/17] flex-col items-center justify-center rounded-[28px] bg-[#C8102E] p-4 text-center text-white shadow-[var(--shadow-lg)] sm:translate-y-8">
                  <TicketX className="size-12" aria-hidden />
                  <p className="mt-3 font-display text-xl font-extrabold leading-tight">DÉJÀ UTILISÉ</p>
                  <p className="mt-3 text-sm font-medium">à 21:04</p>
                  <p className="text-sm font-medium">par Portail A</p>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* REVENTE */}
        <section className="border-t border-line bg-surface/40 py-20" aria-labelledby="revente">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
            <Reveal className="order-2 lg:order-1">
              <div className="mx-auto max-w-sm space-y-3">
                <div className="rounded-3xl border border-line bg-surface p-5">
                  <p className="text-sm text-muted">Caisse · Portail A</p>
                  <dl className="mt-3 grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-surface-2 p-3">
                      <dt className="flex items-center gap-1.5 text-xs text-muted">
                        <Wallet className="size-3.5" aria-hidden /> Wave
                      </dt>
                      <dd className="mt-1 font-display text-lg font-bold tabular">45 000 FCFA</dd>
                    </div>
                    <div className="rounded-2xl bg-surface-2 p-3">
                      <dt className="flex items-center gap-1.5 text-xs text-muted">
                        <Banknote className="size-3.5" aria-hidden /> Espèces
                      </dt>
                      <dd className="mt-1 font-display text-lg font-bold tabular">30 000 FCFA</dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-xs text-subtle">Exemple d&apos;écran</p>
                </div>
                <div className="ml-auto max-w-[85%] rounded-3xl rounded-br-md bg-[#005C4B] p-4 text-[15px] leading-snug text-white shadow-[var(--shadow-lg)]">
                  Bonsoir Awa ! Voici votre ticket VIP pour Afro Night Vol. 7
                  <span className="mt-1 block break-all text-[#9FE7D3] underline">https://…/t/K7P9Q2XMAB</span>
                  <span className="mt-1 block text-right text-xs text-white/70">21:12 ✓✓</span>
                </div>
              </div>
            </Reveal>
            <Reveal className="order-1 lg:order-2">
              <p className="text-sm font-semibold uppercase tracking-widest text-accent">Revente sur place</p>
              <h2 id="revente" className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Vendez à l&apos;entrée. Envoyez sur WhatsApp.
              </h2>
              <p className="mt-4 leading-relaxed text-muted">
                Vos contrôleurs autorisés vendent un ticket en quelques secondes : catégorie, numéro WhatsApp de
                l&apos;acheteur, paiement Wave (avec référence) ou espèces. Le ticket numérique part par WhatsApp, et
                vous suivez la caisse de chaque contrôleur en direct.
              </p>
              <p className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-fg">
                <WhatsAppIcon className="text-[#3DDC84]" /> Lien du ticket envoyé directement à l&apos;acheteur
              </p>
            </Reveal>
          </div>
        </section>

        {/* CTA FINAL */}
        <section className="px-4 py-24 sm:px-6">
          <Reveal>
            <div className="ring-signature relative mx-auto max-w-4xl overflow-hidden rounded-[32px] p-8 text-center sm:p-14">
              <div aria-hidden className="aurora absolute inset-0 opacity-80" />
              <div className="relative">
                <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Votre prochain événement mérite mieux qu&apos;un carnet à souches.</h2>
                <p className="mx-auto mt-4 max-w-xl text-muted">Créez votre compte et générez vos premiers tickets en quelques minutes.</p>
                <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                  <ButtonLink href="/inscription" size="lg" variant="glow">
                    Créer mon événement
                    <ArrowRight className="size-5" aria-hidden />
                  </ButtonLink>
                  <ButtonLink href="/scan" size="lg" variant="secondary">
                    Je suis scanneur
                  </ButtonLink>
                </div>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="relative z-10 border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-subtle sm:flex-row sm:px-6">
          <Logo href={null} className="text-fg" />
          <nav className="flex items-center gap-2" aria-label="Pied de page">
            <ButtonLink href="/connexion" variant="ghost" size="sm">
              Connexion
            </ButtonLink>
            <ButtonLink href="/scan" variant="ghost" size="sm">
              Scanneur
            </ButtonLink>
            <ThemeToggle />
          </nav>
        </div>
      </footer>
    </div>
  );
}
