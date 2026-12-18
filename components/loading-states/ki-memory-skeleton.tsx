'use client';

import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';
import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { AI_MEMORY_PAGE_TITLE } from '@/lib/ai/name';

// Mirrors `KiMemory`: the intro, the note's field with its save button, and the kept versions.
// Without WerkFlow KI, the page's notice.
export function KiMemorySkeleton() {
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

export function KiMemoryPageSkeleton() {
  return (
    <PageShell>
      <PageHeader title={AI_MEMORY_PAGE_TITLE} />
      <PageBody maxWidth="content">
        <KiMemorySkeleton />
      </PageBody>
    </PageShell>
  );
}

/** Einstellungen → Organisation → „Was WerkFlow KI über den Betrieb weiß“, inside the settings shell. */
export function KiOrganizationMemorySkeleton() {
  return (
    <KiOrganizationMemoryFrame>
      <KiMemorySkeleton />
    </KiOrganizationMemoryFrame>
  );
}
