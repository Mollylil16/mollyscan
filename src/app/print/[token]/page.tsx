import type { Metadata } from "next";
import { Suspense } from "react";
import { PrintView } from "./print-view";

export const metadata: Metadata = {
  title: "Impression des tickets",
  robots: { index: false, follow: false },
};

export default function PrintPage({ params }: PageProps<"/print/[token]">) {
  return (
    <Suspense fallback={null}>
      <PrintView params={params} />
    </Suspense>
  );
}
