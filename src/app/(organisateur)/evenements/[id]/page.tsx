import type { Metadata } from "next";
import { Suspense } from "react";
import { EventCenter, EventCenterSkeleton } from "@/components/event-center/event-center";

export const metadata: Metadata = { title: "Centre de contrôle" };

export default function EvenementPage({ params }: PageProps<"/evenements/[id]">) {
  return (
    <Suspense fallback={<EventCenterSkeleton />}>
      <EventCenter params={params} />
    </Suspense>
  );
}
