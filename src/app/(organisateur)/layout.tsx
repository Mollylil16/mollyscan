import { OrganizerHeader } from "@/components/organizer/organizer-header";

export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <OrganizerHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-10">{children}</main>
    </div>
  );
}
