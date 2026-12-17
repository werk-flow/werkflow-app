'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegePageSkeleton() {
  return (
    <PageShell>
      <PageHeader title="Aufträge" actions={<Skeleton className="h-9 w-32" />} />
      <PageBody>
        <AuftraegeContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
