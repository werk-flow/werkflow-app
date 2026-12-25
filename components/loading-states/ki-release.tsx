'use client';

import { useShownServerNavEntries } from '@/components/sidebar/server-nav-entry';
import { Skeleton } from '@/components/ui/skeleton';
import { AI_NOT_RELEASED_NOTICE } from '@/lib/ai/name';

/**
 * Whether the active organization has WerkFlow KI, for the loading screens of its pages. The
 * layout's sidebar entry carries the release (`lib/ai/release-gate.ts`), so the browser reads it
 * from there.
 */
export function useKiReleased(): boolean {
  return useShownServerNavEntries().some((entry) => entry.href === '/ki');
}

/** The line a WerkFlow KI page shows where it is not released, while it loads. */
export function KiNotReleasedSkeleton() {
  return (
    <Skeleton className="text-sm">
      <span className="invisible">{AI_NOT_RELEASED_NOTICE}</span>
    </Skeleton>
  );
}
