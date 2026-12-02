import type { Metadata } from "next";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Ma page publique" };

export default function ProfilPage() {
  return <ProfileForm />;
}
