import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Unbounded } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const unbounded = Unbounded({ variable: "--font-unbounded", subsets: ["latin"], weight: ["500", "700", "800"] });

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: { default: "MollyScan · Billetterie QR infalsifiable", template: "%s · MollyScan" },
  description:
    "Transformez votre affiche en tickets QR uniques, imprimez-les, contrôlez les entrées au téléphone et revendez sur place avec Wave ou en espèces.",
  applicationName: "MollyScan",
  appleWebApp: { capable: true, title: "MollyScan", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "MollyScan",
    title: "MollyScan · Billetterie QR infalsifiable",
    description: "Votre affiche devient un ticket. Chaque ticket ne passe qu'une fois.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0B12",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Applique le thème mémorisé avant le premier rendu (évite le flash). Sombre par défaut. */
const THEME_SCRIPT = `try{var t=localStorage.getItem("ms-theme");if(t==="light")document.documentElement.dataset.theme="light"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${unbounded.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
