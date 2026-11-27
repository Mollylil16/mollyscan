import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Scanneur",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#000000" };

export default function ScanLayout({ children }: { children: React.ReactNode }) {
  return <div className="force-dark flex min-h-dvh flex-col bg-bg text-fg">{children}</div>;
}
