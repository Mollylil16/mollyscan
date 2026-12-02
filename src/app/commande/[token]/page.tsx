import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { OrderView } from "./order-view";

export const metadata: Metadata = {
  title: "Ma commande",
  description: "Suivi de votre commande de billets.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#0B0B12" };

export default function OrderPage({ params }: PageProps<"/commande/[token]">) {
  return (
    <Suspense fallback={null}>
      <OrderView params={params} />
    </Suspense>
  );
}
