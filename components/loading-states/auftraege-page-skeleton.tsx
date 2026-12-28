'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { Skeleton } from '@/components/ui/skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegeHeaderSkeleton() {
  const { activeOrg } = useOrganization();
  const creates = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <PageHeader
      title={<RoleName href="/auftraege" />}
      actions={creates && <Skeleton className="h-9 w-32" />}
    />
  );
}

export function AuftraegePageSkeleton() {
  return (
    <PageShell>
      <AuftraegeHeaderSkeleton />
      <PageBody>
        <AuftraegeContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
