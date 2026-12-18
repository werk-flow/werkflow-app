'use client';

import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';
import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { Skeleton } from '@/components/ui/skeleton';

/** The organization settings frame retains its original editor and version rows. */
function OrganizationNoteSkeleton() {
  const released = useKiReleased();
  if (!released) return <KiNotReleasedSkeleton />;
  return (
    <div className="space-y-6">
      <Skeleton className="h-4 w-full max-w-xl" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-40 w-full rounded-md" />
        <Skeleton className="ml-auto h-9 w-28 rounded-md" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-4 w-36" />
        {Array.from({ length: 2 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

/** Einstellungen → Organisation → „Was WerkFlow KI über den Betrieb weiß“, inside the settings shell. */
export function KiOrganizationMemorySkeleton() {
  return (
    <KiOrganizationMemoryFrame>
      <OrganizationNoteSkeleton />
    </KiOrganizationMemoryFrame>
  );
}
