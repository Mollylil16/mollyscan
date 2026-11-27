import type { Metadata } from "next";
import { Wizard } from "@/components/event-wizard/wizard";

export const metadata: Metadata = { title: "Nouvel événement" };

export default function NouvelEvenementPage() {
  return <Wizard />;
}
